import React, { useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, Alert, Share } from 'react-native';
import { useStore } from '../context/store';
import { useAuth } from '../context/AuthContext';
import PasswordField from '../components/PasswordField';
import { Btn, Chip, Field, H, Row, C, sessionLabel, maskPhone } from '../components/ui';
import { isEmail, normEmail } from '../utils/validators';

const KINDS = {
  students: { title: 'Aluno', fields: [['name', 'Nome'], ['guardian', 'Responsável'], ['phone', 'Telefone do responsável'], ['allergies', 'Alergias e medicações'], ['emergencyName', 'Outro responsável, se o responsável não atender (nome, opcional)'], ['emergencyPhone', 'Telefone do outro responsável'], ['notes', 'Observações importantes (diagnóstico, comunicação, o que ajuda)']] },
  teachers: { title: 'Professor', fields: [['name', 'Nome'], ['email', 'E-mail'], ['phone', 'Telefone']] },
  volunteers: { title: 'Voluntário', fields: [['name', 'Nome'], ['phone', 'Telefone']] },
};

// Campos que recebem a máscara de telefone.
const isPhone = (k) => k === 'phone' || k === 'emergencyPhone';

// Mostra a senha provisória uma única vez, com opção de enviar pelo WhatsApp/mensagem.
const showPassword = (name, email, pass) =>
  Alert.alert(
    'Senha provisória',
    `${name} entra com:\nE-mail: ${email}\nSenha: ${pass}\n\nNo primeiro acesso, será pedida uma senha nova. Esta senha não aparece de novo.`,
    [
      { text: 'Compartilhar', onPress: () => Share.share({ message: `Acesso ao app A Maré Vida\nE-mail: ${email}\nSenha provisória: ${pass}\nNo primeiro acesso você vai criar uma senha nova.` }) },
      { text: 'OK' },
    ]
  );

export default function People() {
  const { data, save, setActive } = useStore();
  const { user, isAdmin, createTeacher, resetTeacherPassword, renewRecovery } = useAuth();
  const [kind, setKind] = useState('students');
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [recOpen, setRecOpen] = useState(false);
  const [recPass, setRecPass] = useState('');
  const K = KINDS[kind];
  const isTeacher = kind === 'teachers';

  const toggleActive = (p) => {
    // Só o administrador ativa/desativa professores; e ninguém desativa o próprio acesso
    // (como só existe um admin e ele não se desativa, o admin nunca fica desativado).
    if (isTeacher && !isAdmin) return Alert.alert('Não é possível', 'Só o administrador pode ativar ou desativar professores.');
    if (isTeacher && p.id === user.id) return Alert.alert('Não é possível', 'Você não pode desativar o seu próprio acesso.');
    setActive(kind, p.id, !p.active);
  };

  const makeRecovery = async () => {
    setBusy(true);
    const r = await renewRecovery(recPass);
    setBusy(false);
    if (r.error) return Alert.alert('Não foi possível gerar', r.error);
    setRecOpen(false);
    setRecPass('');
    Alert.alert('Novo código de recuperação', `${r.recoveryCode}\n\nAnote em papel e guarde em local seguro. Ele aparece só agora, e o código anterior deixou de valer.`);
  };

  if (f) {
    const emailTaken = isTeacher && data.teachers.some((t) => t.id !== f.id && t.email && normEmail(t.email) === normEmail(f.email || ''));
    const ready = f.name && (!isTeacher || isEmail(f.email || '')) && !emailTaken;

    const submit = async () => {
      const patch = {};
      K.fields.forEach(([k]) => (patch[k] = f[k] || ''));
      if (isTeacher) patch.email = normEmail(f.email);
      if (kind === 'students') patch.sessionIds = f.sessionIds;

      if (isTeacher && !f.id) {
        setBusy(true);
        const r = await createTeacher({ name: f.name, email: f.email, phone: f.phone });
        setBusy(false);
        if (r.error) return Alert.alert('Não foi possível cadastrar', r.error);
        showPassword(f.name, normEmail(f.email), r.password);
        return setF(null);
      }
      save(kind, f.id, patch, f.id ? {} : { active: true });
      setF(null);
    };

    const reset = async () => {
      setBusy(true);
      const r = await resetTeacherPassword(f.id, { name: f.name, email: f.email, phone: f.phone || '' });
      setBusy(false);
      if (r.error) return Alert.alert('Não foi possível gerar a senha', r.error);
      showPassword(f.name, normEmail(f.email), r.password);
      setF(null);
    };

    return (
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <H>{f.id ? 'Editar' : 'Novo'} {K.title.toLowerCase()}</H>
        {K.fields.map(([k, l]) => (
          <Field key={k} label={l} value={f[k] || ''}
            onChangeText={(v) => setF({ ...f, [k]: isPhone(k) ? maskPhone(v) : v })}
            multiline={k === 'notes'}
            keyboardType={isPhone(k) ? 'phone-pad' : k === 'email' ? 'email-address' : 'default'}
            maxLength={isPhone(k) ? 15 : undefined}
            autoCapitalize={k === 'email' ? 'none' : undefined}
            autoCorrect={k === 'email' ? false : undefined}
            error={k === 'email' && emailTaken ? 'Já existe um professor com este e-mail.' : undefined} />
        ))}
        {kind === 'students' && !!f.emergency && !f.emergencyName && !f.emergencyPhone && (
          <Text style={{ color: C.mut, marginTop: 6 }}>Contato anterior: {f.emergency}. Passe o nome e o telefone para os campos acima.</Text>
        )}
        {isTeacher && !f.id && <Text style={{ color: C.mut, marginTop: 6 }}>O app gera uma senha provisória para o professor. Ele troca no primeiro acesso.</Text>}
        {kind === 'students' && (
          <>
            <Text style={{ color: C.mut, marginTop: 8 }}>Sessões do aluno</Text>
            <Row>
              {data.sessions.filter((s) => s.active).map((s) => (
                <Chip key={s.id} t={sessionLabel(s)} on={f.sessionIds.includes(s.id)}
                  onPress={() => setF({ ...f, sessionIds: f.sessionIds.includes(s.id) ? f.sessionIds.filter((x) => x !== s.id) : [...f.sessionIds, s.id] })} />
              ))}
            </Row>
          </>
        )}
        {ready
          ? <Btn t={busy ? 'Aguarde…' : isTeacher && !f.id ? 'Cadastrar e gerar senha' : 'Salvar'} disabled={busy} onPress={submit} />
          : <Text style={{ color: C.mut }}>{isTeacher ? 'Informe o nome e um e-mail válido (sem repetir).' : 'Informe o nome.'}</Text>}
        {isTeacher && isAdmin && f.id && f.id !== user.id && ready && (
          <Btn t={f.passHash ? 'Gerar nova senha provisória' : 'Criar acesso ao app'} outline disabled={busy} onPress={reset} />
        )}
        <Btn t="Cancelar" outline onPress={() => setF(null)} />
      </ScrollView>
    );
  }

  const canCreate = !isTeacher || isAdmin;

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Row>{Object.entries(KINDS).map(([k, v]) => <Chip key={k} t={v.title + 's'} on={kind === k} onPress={() => setKind(k)} />)}</Row>
      {canCreate
        ? <Btn t={`+ Novo ${K.title.toLowerCase()}`} onPress={() => setF({ sessionIds: [] })} />
        : <Text style={{ color: C.mut, marginTop: 8 }}>Só o administrador cadastra professores.</Text>}

      {isTeacher && isAdmin && (
        recOpen ? (
          <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 12, marginTop: 8 }}>
            <Text style={{ color: C.ink, fontWeight: '700' }}>Novo código de recuperação</Text>
            <Text style={{ color: C.mut, marginVertical: 6 }}>O código anterior deixa de valer. Digite a sua senha atual para confirmar.</Text>
            <PasswordField label="Sua senha atual" value={recPass} onChangeText={setRecPass} />
            <Btn t={busy ? 'Aguarde…' : 'Gerar código'} disabled={!recPass || busy} onPress={makeRecovery} />
            <Btn t="Cancelar" outline onPress={() => { setRecOpen(false); setRecPass(''); }} />
          </View>
        ) : (
          <Btn t="Gerar novo código de recuperação" outline onPress={() => setRecOpen(true)} />
        )
      )}

      {data[kind].length === 0 && <Text style={{ color: C.mut, marginTop: 12 }}>Nenhum cadastro ainda.</Text>}
      {[...data[kind]].sort((a, b) => (a.name || '').localeCompare(b.name || '')).map((p) => {
        const canEdit = !isTeacher || isAdmin || p.id === user.id; // professor comum só edita o próprio cadastro
        const canToggle = !isTeacher || isAdmin;
        return (
          <View key={p.id} style={{ backgroundColor: '#fff', borderRadius: 12, padding: 12, marginTop: 8, opacity: p.active ? 1 : 0.5 }}>
            <TouchableOpacity disabled={!canEdit} onPress={() => setF({ ...p, sessionIds: p.sessionIds || [] })}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: C.ink }}>{p.name}{isTeacher && p.id === user.id ? ' (você)' : ''}</Text>
              <Text style={{ color: C.mut }}>
                {!p.active ? 'Inativo' : isTeacher ? `${p.email || 'Sem e-mail'}${p.passHash ? '' : ' · sem acesso ao app'}` : (p.phone || 'Toque para editar')}
              </Text>
            </TouchableOpacity>
            {canToggle && <Btn t={p.active ? 'Desativar' : 'Reativar'} outline color={p.active ? C.no : C.ok} onPress={() => toggleActive(p)} />}
          </View>
        );
      })}
    </ScrollView>
  );
};