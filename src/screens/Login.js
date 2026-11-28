
import React, { useState } from 'react';
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useAuth, passwordChecks } from '../context/AuthContext';
import PasswordField from '../components/PasswordField';
import Brand, { cardStyle } from '../components/Brand';
import { Btn, Chip, Field, Link, C } from '../components/ui';
 
const TITLES = { login: 'Área do Professor', first: 'Primeiro acesso', reset: 'Redefinir senha' };
const MONO = Platform.OS === 'ios' ? 'Menlo' : 'monospace';
 
// Mostra o que ainda falta na senha (✓ cumprido, ○ pendente).
function Checklist({ p }) {
  return (
    <View style={{ marginBottom: 8 }}>
      {passwordChecks(p).map((c) => (
        <Text key={c.t} style={{ color: c.ok ? C.ok : C.mut, fontSize: 13 }}>{c.ok ? '✓' : '○'} {c.t}</Text>
      ))}
    </View>
  );
}
 
export default function Login() {
  const { hasCredentials, pendingRecoveryCode, login, registerFirst, confirmSetup, resetWithRecovery } = useAuth();
  const [mode, setMode] = useState(hasCredentials ? 'login' : 'first');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [code, setCode] = useState('');
  const [newCode, setNewCode] = useState(''); // código novo gerado após redefinir a senha
  const [noted, setNoted] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
 
  const shownCode = pendingRecoveryCode || newCode;
  const go = (m) => { setMode(m); setErr(''); setInfo(''); setPass(''); setPass2(''); setCode(''); };
  const strong = passwordChecks(pass).every((c) => c.ok);
 
  const ready =
    mode === 'login' ? !!(email.trim() && pass) :
    mode === 'first' ? !!(name.trim() && email.trim() && strong && pass2) :
    !!(email.trim() && code.trim() && strong && pass2);
 
  const submit = async () => {
    setErr(''); setInfo('');
    if (mode !== 'login' && pass !== pass2) return setErr('As senhas não conferem.');
    setBusy(true);
    if (mode === 'login') {
      const e = await login(email, pass);
      if (e) setErr(e);
    } else if (mode === 'first') {
      const r = await registerFirst({ name, email, password: pass });
      if (r.error) setErr(r.error);
      else { setPass(''); setPass2(''); } // o código de recuperação aparece na próxima tela
    } else {
      const r = await resetWithRecovery({ email, code, password: pass });
      if (r.error) setErr(r.error);
      else { setNewCode(r.recoveryCode); setPass(''); setPass2(''); setCode(''); }
    }
    setBusy(false);
  };
 
  const finishCode = async () => {
    setNoted(false);
    if (pendingRecoveryCode) { await confirmSetup(); return; }
    setNewCode('');
    go('login');
    setInfo('Senha redefinida. Entre com a nova senha.');
  };
 
  if (shownCode) {
    return (
      <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}>
        <Brand />
        <View style={cardStyle}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink, marginBottom: 6 }}>Código de recuperação</Text>
          <Text style={{ color: C.mut }}>
            Anote este código em papel e guarde em local seguro. Ele aparece só agora e é a única forma de recuperar o acesso de administrador se você esquecer a senha. Quem tiver o código consegue redefinir a senha do administrador.
          </Text>
          <View style={{ backgroundColor: '#FFF4D6', borderRadius: 12, padding: 14, marginVertical: 12 }}>
            <Text selectable style={{ fontFamily: MONO, fontSize: 20, fontWeight: '800', color: C.ink, textAlign: 'center', letterSpacing: 1 }}>{shownCode}</Text>
          </View>
          <Chip t="Anotei o código em local seguro" on={noted} onPress={() => setNoted(!noted)} />
          <Btn t="Continuar" disabled={!noted || busy} onPress={finishCode} />
        </View>
      </ScrollView>
    );
  }
 
  const label = mode === 'login' ? 'Acessar Painel do Professor' : mode === 'first' ? 'Criar acesso do administrador' : 'Redefinir senha';
 
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Brand />
        <View style={cardStyle}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink, marginBottom: 6 }}>{TITLES[mode]}</Text>
          {mode === 'first' && <Text style={{ color: C.mut, marginBottom: 6 }}>Primeiro acesso neste aparelho. Você será o administrador: é quem cadastra os professores e redefine senhas.</Text>}
          {mode === 'reset' && <Text style={{ color: C.mut, marginBottom: 6 }}>Esta opção é para o administrador, com o código de recuperação. Se você é professor, peça ao administrador uma nova senha provisória.</Text>}
 
          {mode === 'first' && <Field label="Nome" value={name} onChangeText={setName} autoCapitalize="words" />}
          <Field label="E-mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          {mode === 'reset' && <Field label="Código de recuperação" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={19} placeholder="XXXX-XXXX-XXXX-XXXX" />}
          <PasswordField label={mode === 'login' ? 'Senha' : mode === 'reset' ? 'Nova senha' : 'Senha'} value={pass} onChangeText={setPass} />
          {mode !== 'login' && <Checklist p={pass} />}
          {mode !== 'login' && <PasswordField label="Confirmar senha" value={pass2} onChangeText={setPass2} />}
 
          {mode === 'login' && <Link t="Esqueci minha senha" onPress={() => go('reset')} />}
          {!!info && <Text style={{ color: C.ok, marginVertical: 6 }}>{info}</Text>}
          {!!err && <Text style={{ color: C.no, marginVertical: 6 }}>{err}</Text>}
 
          <Btn t={busy ? 'Aguarde…' : label} disabled={!ready || busy} onPress={submit} />
          {mode === 'reset' && <Link t="‹ Voltar ao login" onPress={() => go('login')} />}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};