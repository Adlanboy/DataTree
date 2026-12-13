import { promises as fs } from 'node:fs';
import path from 'node:path';
import { installAutomaticCaptions } from './video-captions.js';
import { createProvider } from './provider.js';
import { limiter } from '../security/transport.js';

const tasks={
  ask:['Assistente pessoal','Responda à solicitação.'],
  find:['Buscar nos meus arquivos','Identifique arquivos relevantes pelo nome, pasta e etiquetas. Cite somente nomes apresentados.'],
  document:['Resumir documento','Resuma o documento, destacando ações.'],
  conversation:['Resumir conversa','Resuma o diálogo sem inferir dados pessoais.'],
  reply:['Sugerir resposta','Proponha duas respostas respeitosas para o diálogo.'],
  spelling:['Revisar texto','Corrija ortografia e gramática sem alterar o sentido.'],
  translate:['Traduzir','Traduza o conteúdo para o idioma pedido.'],
  caption:['Criar legenda','Escreva uma legenda curta para a descrição.'],
  organize:['Organizar biblioteca','Sugira um plano de organização por pasta para estes arquivos.'],
  network:['Conexões profissionais','Sugira estratégias de conexão a partir da área profissional informada.'],
  spam:['Analisar spam','Aponte sinais de spam e risco de falsos positivos, sem punir ninguém.'],
  moderation:['Apoiar revisão humana','Explique pontos para revisão humana. Não decida punições.'],
  image:['Gerar imagem',''],
  profile:['Escrever perfil profissional','Escreva uma apresentação com os dados fornecidos. Não invente qualificações.'],
  service:['Atendimento empresarial','Proponha uma resposta de atendimento sem assumir compromissos.'],
  posts:['Pesquisar meus posts','Encontre as publicações mais próximas semanticamente da solicitação. Cite apenas textos apresentados.'],
  transcribe:['Transcrever áudio','']
};
const dialogTasks=new Set(['conversation','reply']);
const base='/api/assistant';
export function installAssistant(app,{db,auth,vault,invalid,text,uploadDir,identity,accounts}) {
  const provider=createProvider(process.env);
  const daily=Number(process.env.ROOT_AI_DAILY || 20);
  if (!Number.isInteger(daily)||daily<1||daily>500) throw Error('ROOT_AI_DAILY inválido');
  db.exec(`CREATE TABLE IF NOT EXISTS ai_consent(
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    contact_id TEXT REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL,
    until INTEGER NOT NULL, PRIMARY KEY(user_id,contact_id)
  )`);
  const canUse=(user,k)=>Object.hasOwn(tasks,k) && (k!=='moderation'||['staff','dev'].includes(user.account_role))
    && (k!=='image'||provider?.images) && (k!=='transcribe'||provider?.audio);
  const used=id=>db.prepare('SELECT count(*) total FROM root_usage WHERE user_id=? AND at>?').get(id,Date.now()-86400000).total;
  const history=db.prepare('SELECT rowid,operation,provider,at,result FROM root_usage WHERE user_id=? AND result IS NOT NULL ORDER BY at DESC LIMIT 25');
  const consent=(a,b)=>!!db.prepare('SELECT 1 FROM ai_consent WHERE user_id=? AND contact_id=? AND provider=? AND until>?')
    .get(a,b,provider.origin,Date.now());
  const conversations=db.prepare(`SELECT id,username FROM users WHERE id IN (
    SELECT receiver_id FROM messages WHERE sender_id=? UNION SELECT sender_id FROM messages WHERE receiver_id=?)
    ORDER BY username LIMIT 100`);
  const hasPair=(a,b)=>!identity.blocked(a,b) && !!db.prepare(`SELECT 1 FROM messages
    WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) LIMIT 1`).get(a,b,b,a);
  const files=db.prepare(`SELECT f.id,f.original_name AS name,f.mime_type AS type,f.size_bytes AS bytes,f.folder,f.tags
    FROM files f WHERE owner_id=? ORDER BY created_at DESC LIMIT 80`);
  app.get(base,auth,(req,res)=>{
    const user=req.user.id;
    const list=Object.keys(tasks).filter(k=>canUse(req.account,k)).map(key=>({key,label:tasks[key][0]}));
    const contacts=provider ? conversations.all(user,user).filter(c=>!identity.blocked(user,c.id)).map(c=>({
      ...c,allowed:consent(user,c.id),approved:user===c.id||consent(c.id,user)
    })):[];
    const recent=history.all(user).map(({result,...entry})=>{
      try {return {...entry,answer:vault.open(result,'ai:'+user)};} catch {return {...entry,answer:null};}
    });
    res.json({origin:provider?.origin,model:provider?.model,enabled:!!provider,tasks:list,contacts,
      files:provider?files.all(user):[],daily,used:used(user),history:recent});
  });
  app.delete(base+'/history',auth,(req,res)=>{
    db.prepare('UPDATE root_usage SET result=NULL WHERE user_id=?').run(req.user.id);
    res.sendStatus(204);
  });
  app.put(base+'/contacts/:id',auth,(req,res)=>{
    const me=req.user.id,other=req.params.id;
    if (req.body?.allow===false) db.prepare('DELETE FROM ai_consent WHERE user_id=? AND contact_id=?').run(me,other);
    else {
      if (!provider||req.body?.provider!==provider.origin||req.body?.allow!==true||!hasPair(me,other)) throw invalid('Conversa indisponível.');
      db.prepare('INSERT OR REPLACE INTO ai_consent VALUES(?,?,?,?)').run(me,other,provider.origin,Date.now()+3600000);
    }
    res.sendStatus(204);
  });
  const reserve=db.transaction((user,operation)=>{
    if (used(user)>=daily) return null;
    db.prepare('DELETE FROM root_usage WHERE at<?').run(Date.now()-30*86400000);
    return db.prepare('INSERT INTO root_usage(user_id,at,operation,provider) VALUES(?,?,?,?)')
      .run(user,Date.now(),operation,provider.origin).lastInsertRowid;
  });
  const active=new Set();
  installAutomaticCaptions(app,{db,auth,provider,uploadDir,accounts,reserve,active});
  app.post(base,auth,limiter(6,60000,req=>req.user.id),async(req,res)=>{
    if (!provider) return res.status(503).json({error:'Nenhum provedor configurado.'});
    const user=req.user.id;
    const {operation,contactId,fileId,consent:accepted,provider:origin,save}=req.body||{};
    if (typeof operation!=='string'||!canUse(req.account,operation)||accepted!==true||origin!==provider.origin)
      return res.status(403).json({error:'Confirme a operação e o provedor.'});
    if (active.has(user) || active.size>=8) return res.status(429).json({error:'Há solicitações em andamento.'});
    const question=text(req.body.question??'','Solicitação',3000);
    let context=null,audio;
    const dialog=dialogTasks.has(operation)||(operation==='translate'&&contactId);
    if (dialog) {
      if (typeof contactId!=='string'||!hasPair(user,contactId)||!consent(user,contactId)||!consent(contactId,user))
        return res.status(403).json({error:'Todos os participantes precisam autorizar o uso da conversa.'});
      context=db.prepare(`SELECT CASE WHEN sender_id=@me THEN 'eu' ELSE 'contato' END AS pessoa,substr(text,1,500) AS texto
        FROM messages m WHERE ((sender_id=@me AND receiver_id=@other) OR (sender_id=@other AND receiver_id=@me))
        AND deleted_at IS NULL AND expires_at IS NULL AND text<>''
        AND NOT EXISTS(SELECT 1 FROM chat_marks WHERE owner_id IN (@me,@other) AND message_id=m.id AND hidden=1)
        AND NOT EXISTS(SELECT 1 FROM chat_once WHERE message_id=m.id)
        AND NOT EXISTS(SELECT 1 FROM chat_sealed WHERE message_id=m.id)
        ORDER BY created_at DESC,rowid DESC LIMIT 20`).all({me:user,other:contactId}).reverse();
      if (!context.length) throw invalid('Nenhum texto elegível para análise.');
    } else if (operation==='document'||operation==='transcribe') {
      const file=typeof fileId==='string' && db.prepare(`SELECT f.*,substr(d.indexed_text,1,12000) AS indexed FROM files f LEFT JOIN file_details d ON d.file_id=f.id
        WHERE f.owner_id=? AND f.id=?`).get(user,fileId);
      if (!file||path.basename(file.stored_name)!==file.stored_name) return res.sendStatus(404);
      const location=path.join(uploadDir,file.stored_name);
      if (operation==='transcribe') {
        if (!file.mime_type.startsWith('audio/')||file.size_bytes>8*1024*1024) throw invalid('Escolha um áudio de até 8 MB.');
        audio=new Blob([await fs.readFile(location)],{type:file.mime_type});
      } else {
        context=file.indexed;
        if (file.mime_type==='text/plain'&&file.size_bytes<=512*1024)
          context=(await fs.readFile(location,'utf8')).slice(0,12000);
        if (!context) throw invalid('Indexe o documento na biblioteca ou use texto simples de até 512 KB.');
      }
      if (!accounts.valid(req.user)||!db.prepare('SELECT 1 FROM files WHERE id=? AND owner_id=?').get(file.id,user)) return res.sendStatus(403);
    } else if (['find','organize'].includes(operation)) {
      context=files.all(user).map(({name,folder,tags})=>[name.slice(0,90),folder.slice(0,50),tags.slice(0,50)]);
    } else if (operation==='posts') {
      context=db.prepare(`SELECT substr(content,1,400) AS texto FROM posts WHERE author_id=? AND removed_at IS NULL
        AND story_until IS NULL AND (publish_at IS NULL OR publish_at<=?) ORDER BY created_at DESC LIMIT 30`).all(user,new Date().toISOString());
    }
    if (!question && !context && !audio) throw invalid('Informe o texto para análise.');
    if (active.has(user)||active.size>=8) return res.sendStatus(429);
    const row=reserve.immediate(user,operation);
    if (!row) return res.status(429).json({error:'Cota das últimas 24 horas atingida.'});
    active.add(user);
    try {
      const result=await provider.generate({task:tasks[operation][1],question,context,audio,image:operation==='image'});
      if (!accounts.valid(req.user) || (dialog && (!consent(user,contactId)||!consent(contactId,user)||!hasPair(user,contactId))))
        return res.sendStatus(403);
      if (save===true && result.answer && !dialog && !fileId)
        db.prepare('UPDATE root_usage SET result=? WHERE rowid=? AND user_id=?').run(vault.seal(result.answer,'ai:'+user),row,user);
      res.json(result);
    } catch {
      res.status(503).json({error:'O provedor não retornou uma resposta utilizável.'});
    } finally {active.delete(user);}
  });
}
