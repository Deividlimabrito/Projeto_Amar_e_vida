import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { useStore } from './store';
import { isEmail, normEmail } from '../utils/validators';

// FASE OFFLINE: login guardado no aparelho (senha só como hash com sal).
// Quando o Firebase entrar, troque apenas o miolo deste arquivo; as telas continuam iguais.
//
// Mudanças desta versão:
// - Sem código da escola: o primeiro acesso cria o ADMINISTRADOR (role: 'admin').
// - Senha forte obrigatória (10+ caracteres, maiúscula, minúscula, número e símbolo).
// - Código de recuperação do admin (mostrado uma única vez, guardado só como hash).
// - Bloqueio por tentativas erradas, com espera crescente, salvo no aparelho.
// - Sessão expira após 30 min com o app em segundo plano.

const SESSION_KEY = 'mare-vida-session';
const LOCK_KEY = 'mare-vida-lock';
const ACTIVE_KEY = 'mare-vida-last-active';
const ROUNDS = 500; // não altere: mudaria o hash das senhas já cadastradas
const MAX_FAILS = 5;
const LOCK_STEPS_S = [30, 60, 300, 900]; // 30 s, 1 min, 5 min, 15 min (e continua em 15 min)
const IDLE_MS = 30 * 60 * 1000;

const hex = (bytes) => Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
const newSalt = () => hex(Crypto.getRandomBytes(16));

async function hashPassword(password, salt) {
  let h = `${salt}:${password}`;
  for (let i = 0; i < ROUNDS; i++) {
    h = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, h + salt);
  }
  return h;
}
async function makeCredentials(password) {
  const salt = newSalt();
  return { salt, passHash: await hashPassword(password, salt) };
}

// Alfabeto sem caracteres que se confundem (0/O, 1/l/I). 32 símbolos: sem viés no sorteio.
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomFrom = (n) => Array.from(Crypto.getRandomBytes(n)).map((b) => ABC[b % ABC.length]).join('');

// Senha provisória dos professores: 8 caracteres, troca obrigatória no primeiro acesso.
const provisional = () => randomFrom(8);

// Código de recuperação do admin: XXXX-XXXX-XXXX-XXXX (80 bits).
const newRecoveryCode = () => randomFrom(16).match(/.{4}/g).join('-');
const normCode = (c = '') => c.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
async function makeRecovery(code) {
  const recSalt = newSalt();
  return { recSalt, recHash: await hashPassword(normCode(code), recSalt) };
}

// ---------- Política de senha ----------
const COMMON = ['123456', '12345678', 'qwerty', 'abc123', 'password', 'senha', 'admin', 'mudar', 'marevida', 'felipe', '111111', '000000'];

// Lista de requisitos para a tela mostrar o que falta (✓ / ✗).
export const passwordChecks = (p = '') => [
  { ok: p.length >= 10, t: 'Pelo menos 10 caracteres' },
  { ok: /[a-z]/.test(p), t: 'Uma letra minúscula' },
  { ok: /[A-Z]/.test(p), t: 'Uma letra maiúscula' },
  { ok: /\d/.test(p), t: 'Um número' },
  { ok: /[^A-Za-z0-9]/.test(p), t: 'Um símbolo (! @ # $ %)' },
];

// Devolve null se a senha serve, ou o texto do problema.
export function passwordProblem(p = '', { name = '', email = '' } = {}) {
  if (p.length < 10) return 'A senha precisa ter pelo menos 10 caracteres.';
  if (!/[a-z]/.test(p)) return 'Inclua pelo menos uma letra minúscula.';
  if (!/[A-Z]/.test(p)) return 'Inclua pelo menos uma letra maiúscula.';
  if (!/\d/.test(p)) return 'Inclua pelo menos um número.';
  if (!/[^A-Za-z0-9]/.test(p)) return 'Inclua pelo menos um símbolo (por exemplo ! @ # $ %).';
  const low = p.toLowerCase();
  if (COMMON.some((c) => low.includes(c))) return 'Essa senha é muito previsível. Evite palavras comuns.';
  if (/(.)\1{3,}/.test(p)) return 'Evite repetir o mesmo caractere várias vezes seguidas.';
  const local = normEmail(email || '').split('@')[0];
  if (local.length >= 4 && low.includes(local)) return 'A senha não pode conter o seu e-mail.';
  const first = (name || '').trim().split(/\s+/)[0].toLowerCase();
  if (first.length >= 4 && low.includes(first)) return 'A senha não pode conter o seu nome.';
  return null;
}

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const { data, save } = useStore();
  const [sessionId, setSessionId] = useState(undefined); // undefined = carregando
  const [pendingSetup, setPendingSetup] = useState(null); // { id, code }: admin criado, código ainda não confirmado
  const lock = useRef({ n: 0, level: 0, until: 0 });
  const appState = useRef(AppState.currentState);

  // Carrega sessão e bloqueio salvos. Se ficou parado tempo demais, pede login de novo.
  useEffect(() => {
    (async () => {
      try {
        const [sid, lk, act] = await Promise.all([
          AsyncStorage.getItem(SESSION_KEY),
          AsyncStorage.getItem(LOCK_KEY),
          AsyncStorage.getItem(ACTIVE_KEY),
        ]);
        if (lk) lock.current = { ...lock.current, ...JSON.parse(lk) };
        if (sid && act && Date.now() - Number(act) > IDLE_MS) {
          await AsyncStorage.removeItem(SESSION_KEY);
          setSessionId(null);
        } else {
          setSessionId(sid || null);
        }
      } catch {
        setSessionId(null);
      }
    })();
  }, []);

  // Sessão expira se o app ficar em segundo plano por mais de IDLE_MS.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next) => {
      const prev = appState.current;
      appState.current = next;
      try {
        if (next === 'background') {
          await AsyncStorage.setItem(ACTIVE_KEY, String(Date.now()));
        } else if (next === 'active' && prev === 'background') {
          const act = Number(await AsyncStorage.getItem(ACTIVE_KEY));
          if (act && Date.now() - act > IDLE_MS) {
            await AsyncStorage.removeItem(SESSION_KEY);
            setSessionId(null);
          }
          await AsyncStorage.setItem(ACTIVE_KEY, String(Date.now()));
        }
      } catch {}
    });
    return () => sub.remove();
  }, []);

  const user = data.teachers.find((t) => t.id === sessionId && t.active && t.passHash) || null;
  const credentialed = data.teachers.filter((t) => t.active && t.passHash);
  // Conta também os desativados: se o único admin fosse desativado, o primeiro acesso reabriria para qualquer um.
  const hasCredentials = data.teachers.some((t) => t.passHash);
  // Aparelhos já em uso (antes do papel de admin existir): o 1º professor com login vale como admin.
  const hasAdmin = credentialed.some((t) => t.role === 'admin');
  const isAdmin = !!user && (user.role === 'admin' || (!hasAdmin && credentialed[0]?.id === user.id));
  const findByEmail = (email) => data.teachers.find((t) => t.email && normEmail(t.email) === normEmail(email));

  // ---------- Bloqueio por tentativas ----------
  const persistLock = () => { AsyncStorage.setItem(LOCK_KEY, JSON.stringify(lock.current)).catch(() => {}); };
  const locked = () => {
    const wait = lock.current.until - Date.now();
    if (wait <= 0) return null;
    const s = Math.ceil(wait / 1000);
    return `Muitas tentativas. Aguarde ${s < 60 ? `${s}s` : `${Math.ceil(s / 60)} min`}.`;
  };
  const fail = () => {
    const l = lock.current;
    l.n += 1;
    if (l.n >= MAX_FAILS) {
      l.level += 1;
      l.n = 0;
      l.until = Date.now() + LOCK_STEPS_S[Math.min(l.level - 1, LOCK_STEPS_S.length - 1)] * 1000;
    }
    persistLock();
  };
  const clearFails = () => { lock.current = { n: 0, level: 0, until: 0 }; persistLock(); };

  const startSession = async (id) => {
    await AsyncStorage.setItem(SESSION_KEY, id);
    await AsyncStorage.setItem(ACTIVE_KEY, String(Date.now()));
    setSessionId(id);
  };

  // login/changePassword devolvem null (sucesso) ou um texto de erro.
  // registerFirst, resetWithRecovery, renewRecovery, createTeacher e resetTeacherPassword devolvem objeto: { error } ou os dados.
  const login = async (email, password) => {
    const lockMsg = locked(); if (lockMsg) return lockMsg;
    const t = findByEmail(email);
    if (!t || !t.passHash) {
      await hashPassword(password, 'sal-falso'); // mesmo tempo de resposta, para não revelar se o e-mail existe
      fail();
      return 'E-mail ou senha incorretos.';
    }
    if ((await hashPassword(password, t.salt)) !== t.passHash) { fail(); return 'E-mail ou senha incorretos.'; }
    if (!t.active) return 'Este acesso está desativado. Fale com o administrador.';
    clearFails();
    await startSession(t.id);
    return null;
  };

  const logout = async () => { await AsyncStorage.removeItem(SESSION_KEY); setSessionId(null); };

  // Primeiro acesso do aparelho: cria o ADMINISTRADOR. Não inicia a sessão: a tela precisa mostrar
  // o código de recuperação e chamar confirmSetup() quando a pessoa disser que anotou.
  const registerFirst = async ({ name, email, password }) => {
    if (hasCredentials) return { error: 'Já existe um administrador neste aparelho. Entre com seu e-mail.' };
    if (!name.trim()) return { error: 'Informe seu nome.' };
    if (!isEmail(email)) return { error: 'Informe um e-mail válido.' };
    const problem = passwordProblem(password, { name, email });
    if (problem) return { error: problem };
    const code = newRecoveryCode();
    const id = save('teachers', undefined, {
      name: name.trim(), email: normEmail(email), phone: '', role: 'admin',
      ...(await makeCredentials(password)), ...(await makeRecovery(code)), mustChange: false,
    }, { active: true });
    setPendingSetup({ id, code });
    return { recoveryCode: code };
  };

  const confirmSetup = async () => {
    if (!pendingSetup) return;
    await startSession(pendingSetup.id);
    setPendingSetup(null);
  };

  // Admin esqueceu a senha: e-mail + código de recuperação. O código é de uso único: devolve um novo.
  const resetWithRecovery = async ({ email, code, password }) => {
    const lockMsg = locked(); if (lockMsg) return { error: lockMsg };
    const t = findByEmail(email);
    const ok = !!t && t.active && !!t.recHash && (await hashPassword(normCode(code), t.recSalt)) === t.recHash;
    if (!ok) { fail(); return { error: 'E-mail ou código de recuperação incorretos.' }; }
    const problem = passwordProblem(password, t);
    if (problem) return { error: problem };
    const newCode = newRecoveryCode();
    save('teachers', t.id, { ...(await makeCredentials(password)), ...(await makeRecovery(newCode)), mustChange: false });
    clearFails();
    return { recoveryCode: newCode };
  };

  // Admin logado gera um novo código de recuperação (também serve para quem já usava o app antes).
  const renewRecovery = async (currentPassword) => {
    if (!isAdmin) return { error: 'Apenas o administrador pode fazer isso.' };
    const lockMsg = locked(); if (lockMsg) return { error: lockMsg };
    if ((await hashPassword(currentPassword, user.salt)) !== user.passHash) { fail(); return { error: 'Senha atual incorreta.' }; }
    const code = newRecoveryCode();
    save('teachers', user.id, { role: 'admin', ...(await makeRecovery(code)) });
    clearFails();
    return { recoveryCode: code };
  };

  const changePassword = async (newPassword, currentPassword = null) => {
    if (!user) return 'Sessão expirada.';
    if (currentPassword !== null) {
      const lockMsg = locked(); if (lockMsg) return lockMsg;
      if ((await hashPassword(currentPassword, user.salt)) !== user.passHash) { fail(); return 'Senha atual incorreta.'; }
    }
    const problem = passwordProblem(newPassword, user);
    if (problem) return problem;
    if ((await hashPassword(newPassword, user.salt)) === user.passHash) return 'A nova senha precisa ser diferente da atual.';
    save('teachers', user.id, { ...(await makeCredentials(newPassword)), mustChange: false });
    return null;
  };

  // O administrador cadastra um professor. Devolve { password } (provisória) ou { error }.
  const createTeacher = async ({ name, email, phone }) => {
    if (!user) return { error: 'Sessão expirada.' };
    if (!isAdmin) return { error: 'Apenas o administrador pode cadastrar professores.' };
    if (!name.trim()) return { error: 'Informe o nome.' };
    if (!isEmail(email)) return { error: 'Informe um e-mail válido.' };
    if (findByEmail(email)) return { error: 'Já existe um professor com este e-mail.' };
    const password = provisional();
    save('teachers', undefined, { name: name.trim(), email: normEmail(email), phone: phone || '', ...(await makeCredentials(password)), mustChange: true }, { active: true });
    return { password };
  };

  // O administrador gera nova senha provisória (ou libera o acesso de um cadastro antigo sem login).
  // `patch` pode trazer name/email/phone editados no formulário.
  const resetTeacherPassword = async (id, patch = {}) => {
    if (!user) return { error: 'Sessão expirada.' };
    if (!isAdmin) return { error: 'Apenas o administrador pode redefinir senhas.' };
    if (!isEmail(patch.email || '')) return { error: 'Informe um e-mail válido.' };
    const other = findByEmail(patch.email);
    if (other && other.id !== id) return { error: 'Já existe um professor com este e-mail.' };
    const password = provisional();
    save('teachers', id, { ...patch, email: normEmail(patch.email), ...(await makeCredentials(password)), mustChange: true });
    return { password };
  };

  if (sessionId === undefined) return null;
  return (
    <Ctx.Provider value={{
      user, isAdmin, hasCredentials,
      pendingRecoveryCode: pendingSetup ? pendingSetup.code : null,
      login, logout, registerFirst, confirmSetup, resetWithRecovery, renewRecovery,
      changePassword, createTeacher, resetTeacherPassword,
    }}>
      {children}
    </Ctx.Provider>
  );
};