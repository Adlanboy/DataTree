import {calendarTerms,prepareDraft,replyTask,serviceTask,reviewTask,outputSchema,reviewAnswer} from "./review.js";
import { minorStatus } from "../security/minors.js";
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { installAutomaticCaptions } from './video-captions.js';
import { organizeTask, installOrganizer } from "./organizer.js";
import { feedSearch, feedTask } from "./feed-search.js";
import { connections, networkTask } from "./network.js";
import { createProvider } from './provider.js';
import { limiter } from '../security/transport.js';

const tasks={
  ask:['Assistente pessoal','Responda à solicitação.'],
  find:['Buscar nos meus arquivos','Identifique arquivos relevantes pelo nome, pasta e etiquetas. Cite somente nomes apresentados.'],
  document:['Resumir documento','Resuma o documento, destacando ações.'],
  conversation:['Resumir conversa','Resuma o diálogo sem inferir dados pessoais.'],
  reply:['Sugerir resposta',replyTask],
  spelling:['Revisar texto','Corrija ortografia e gramática sem alterar o sentido.'],
  translate:['Traduzir','Traduza fielmente para o idioma pedido. Preserve datas, nomes próprios e dias da semana. Entregue apenas a tradução.'],
  caption:['Criar legenda','Escreva uma legenda curta para a descrição.'],
  organize:['Organizar biblioteca',organizeTask],
  network:['Conexões profissionais',networkTask],
  spam:['Analisar spam',reviewTask('spam')],
  moderation:['Apoiar revisão humana',reviewTask('moderation')],
  image:['Gerar imagem',''],
  profile:['Escrever perfil profissional','Escreva uma apresentação com os dados fornecidos. Não invente qualificações.'],
  service:['Atendimento empresarial',serviceTask],
  feed:['Pesquisar publicações do feed',feedTask],
  posts:['Pesquisar meus posts','Encontre as publicações mais próximas semanticamente da solicitação. Cite apenas textos apresentados.'],
  transcribe:['Transcrever áudio','']
};
const dialogTasks=new Set(['conversation','reply']);
const base='/api/assistant';
export function installAssistant(app,{db,auth,documents,vault,invalid,text,uploadDir,identity,accounts,moveOwnedFiles}) {
  app.use(base,(_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  const organize=installOrganizer(app,{db,auth,invalid,moveOwnedFiles});
  const provider=createProvider(process.env);
  const daily=Number(process.env.ROOT_AI_DAILY || 20);
  if (!Number.isInteger(daily)||daily<1||daily>500) throw Error('ROOT_AI_DAILY inválido');
  db.exec(`CREATE TABLE IF NOT EXISTS ai_consent(
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    contact_id TEXT REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL,
    until INTEGER NOT NULL, PRIMARY KEY(user_id,contact_id)
  );
  CREATE INDEX IF NOT EXISTS root_usage_age ON root_usage(at);
  CREATE INDEX IF NOT EXISTS ai_consent_until ON ai_consent(until);
  CREATE TRIGGER IF NOT EXISTS revoke_ai_on_block AFTER INSERT ON message_blocks
  BEGIN
    DELETE FROM ai_consent WHERE (user_id=NEW.blocker_id AND contact_id=NEW.blocked_id)
      OR (user_id=NEW.blocked_id AND contact_id=NEW.blocker_id);
  END;`);
  const cutoff=()=>Date.now()-30*86400000;
  const purge=db.transaction(()=>{
    db.prepare('DELETE FROM root_usage WHERE at<=?').run(cutoff());
    db.prepare('DELETE FROM ai_consent WHERE until<=?').run(Date.now());
  });
  purge();
  const cleanup=setInterval(()=>{
    if (!db.open) return clearInterval(cleanup);
    try { purge(); } catch { console.warn('Falha ao limpar histórico do ROOT AI. Nova tentativa em uma hora.'); }
  },3600000);
  cleanup.unref();
  const canUse=(user,k)=>Object.hasOwn(tasks,k) && (k!=='moderation'||['staff','dev'].includes(user.account_role))
    && (k!=='image'||provider?.images) && (k!=='transcribe'||provider?.audio);
  const used=id=>db.prepare('SELECT count(*) total FROM root_usage WHERE user_id=? AND at>?').get(id,Date.now()-86400000).total;
  const history=db.prepare('SELECT rowid,operation,provider,at,result FROM root_usage WHERE user_id=? AND at>? AND result IS NOT NULL ORDER BY at DESC LIMIT 25');
  const consent=(a,b)=>!!db.prepare('SELECT 1 FROM ai_consent WHERE user_id=? AND contact_id=? AND provider=? AND until>?')
    .get(a,b,provider.origin,Date.now());
  const conversations=db.prepare(`SELECT id,username FROM users WHERE id IN (
    SELECT receiver_id FROM messages WHERE sender_id=? UNION SELECT sender_id FROM messages WHERE receiver_id=?)
    ORDER BY username LIMIT 100`);
  const minor=minorStatus(db);
  const eligiblePair=(a,b)=>!minor(a)&&!minor(b)&&!identity.blocked(a,b);
  const hasPair=(a,b)=>eligiblePair(a,b) && !!db.prepare(`SELECT 1 FROM messages
    WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) LIMIT 1`).get(a,b,b,a);
  const files=db.prepare(`SELECT f.id,f.original_name AS name,f.mime_type AS type,f.size_bytes AS bytes,f.folder,f.tags
    FROM files f WHERE owner_id=? ORDER BY created_at DESC,f.id LIMIT 80`);
  app.get(base,auth,(req,res)=>{
    const user=req.user.id;
    const list=Object.keys(tasks).filter(k=>canUse(req.account,k)).map(key=>({key,label:key==='image' && provider?.geometric ? 'Criar ilustração geométrica' : tasks[key][0]}));
    const contacts=provider ? conversations.all(user,user).filter(c=>eligiblePair(user,c.id)).map(c=>({
      ...c,allowed:consent(user,c.id),approved:user===c.id||consent(c.id,user)
    })):[];
    const recent=history.all(user,cutoff()).map(({result,...entry})=>{
      try {return {...entry,answer:vault.open(result,'ai:'+user)};} catch {return {...entry,answer:null};}
    });
    res.json({origin:provider?.origin,model:provider?.model,enabled:!!provider,tasks:list,contacts,
      files:provider?files.all(user):[],daily,used:used(user),history:recent});
  });
  const saving=new Set();
  app.delete(base+'/history',auth,(req,res)=>{
    saving.delete(req.user.id);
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
    return db.prepare('INSERT INTO root_usage(user_id,at,operation,provider) VALUES(?,?,?,?)')
      .run(user,Date.now(),operation,provider.origin).lastInsertRowid;
  });
  app.get(base+'/audio',auth,(_req,res)=>res.set('Cache-Control','private, no-store')
    .json({enabled:!!provider?.audio,origin:provider?.audio?provider.origin:undefined}));
  const active=new Set();
  installAutomaticCaptions(app,{db,auth,provider,uploadDir,accounts,reserve,active});
  app.post(base,auth,limiter(6,60000,req=>req.user.id),async(req,res)=>{
    if (!provider) return res.status(503).json({error:'Nenhum provedor configurado.'});
    const user=req.user.id;
    const {operation,contactId,fileId,messageId,consent:accepted,provider:origin,save}=req.body||{};
    if (typeof operation!=='string'||!canUse(req.account,operation)||accepted!==true||origin!==provider.origin)
      return res.status(403).json({error:'Confirme a operação e o provedor.'});
    if (active.has(user) || active.size>=8) return res.status(429).json({error:'Há solicitações em andamento.'});
    const question=text(req.body.question??'','Solicitação',3000);
    let context=null,audio,source,proposal;
    const dialog=dialogTasks.has(operation)||(operation==='translate'&&contactId);
    if (operation==='moderation') {
      source=()=>canUse(db.prepare('SELECT account_role FROM users WHERE id=?').get(user)||{},operation);
    } else if (dialog) {
      if (typeof contactId!=='string'||!hasPair(user,contactId)||!consent(user,contactId)||!consent(contactId,user))
        return res.status(403).json({error:'Todos os participantes precisam autorizar o uso da conversa.'});
      const dialogue=()=>db.prepare(`SELECT CASE WHEN sender_id=@me THEN 'eu' ELSE 'contato' END AS pessoa,substr(chat_open_body(m.id,m.sender_id,m.receiver_id,m.created_at,m.body_sealed),1,500) AS texto
        FROM messages m WHERE ((sender_id=@me AND receiver_id=@other) OR (sender_id=@other AND receiver_id=@me))
        AND deleted_at IS NULL AND expires_at IS NULL AND body_sealed IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM chat_marks WHERE owner_id IN (@me,@other) AND message_id=m.id AND hidden=1)
        AND NOT EXISTS(SELECT 1 FROM chat_once WHERE message_id=m.id)
        AND NOT EXISTS(SELECT 1 FROM chat_sealed WHERE message_id=m.id)
        ORDER BY created_at DESC,rowid DESC LIMIT 20`).all({me:user,other:contactId}).reverse();
      context=dialogue();
      if (!context.length) throw invalid('Nenhum texto elegível para análise.');
      source=()=>consent(user,contactId) && consent(contactId,user) && hasPair(user,contactId)
        && JSON.stringify(context)===JSON.stringify(dialogue());
    } else if (operation==='document'||operation==='transcribe') {
      const chat=messageId!==undefined;
      if (chat && (operation!=='transcribe'||typeof messageId!=='string'||fileId!=null))
        throw invalid('Escolha uma única origem para o áudio.');
      const locate=chat ? ()=>db.prepare(`SELECT f.* FROM messages m
        JOIN message_attachments a ON m.id=a.message_id JOIN files f ON f.id=a.file_id AND f.owner_id=m.sender_id
        WHERE m.sender_id=? AND m.id=? AND m.deleted_at IS NULL AND m.expires_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM chat_marks k WHERE k.owner_id=m.sender_id AND k.message_id=m.id AND k.hidden=1)
        AND NOT EXISTS (SELECT 1 FROM chat_once o WHERE o.message_id=m.id)
        AND NOT EXISTS (SELECT 1 FROM chat_sealed s WHERE s.message_id=m.id)`).get(user,messageId)
        : ()=>typeof fileId==='string' && db.prepare('SELECT * FROM files WHERE owner_id=? AND id=?').get(user,fileId);
      const file=locate();
      if (!file||path.basename(file.stored_name)!==file.stored_name) return res.sendStatus(404);
      source=()=>locate()?.stored_name===file.stored_name;
      const location=path.join(uploadDir,file.stored_name);
      if (operation==='transcribe') {
        if (!file.mime_type.startsWith('audio/')||file.size_bytes>8*1024*1024) throw invalid('Escolha um áudio de até 8 MB.');
        audio=new Blob([await fs.readFile(location)],{type:file.mime_type});
      } else {
        if (file.mime_type==='text/plain'&&file.size_bytes<=512*1024)
          context=(await fs.readFile(location,'utf8')).slice(0,12000);
        else {
          const indexed=documents.read(user,file.id);
          context=indexed?.text.slice(0,12000);
          if(indexed) source=indexed.valid;
        }
        if (!context) throw invalid('Indexe o documento na biblioteca ou use texto simples de até 512 KB.');
      }
      if (res.destroyed||!accounts.valid(req.user)||!source()) return res.sendStatus(403);
    } else if (operation==='organize') {
      proposal=organize(user);
      context=proposal.context;
    } else if (operation==='find'||operation==='posts') {
      // Keep identifiers local. A stale response must not outlive its source.
      const search=operation==='find'
        ? ()=>files.all(user).map(({id,name,folder,tags})=>({id,value:[name.slice(0,90),folder.slice(0,50),tags.slice(0,50)]}))
        : ()=>db.prepare(`SELECT id,substr(content,1,400) AS texto FROM posts WHERE author_id=? AND removed_at IS NULL
            AND story_until IS NULL AND (publish_at IS NULL OR publish_at<=?) ORDER BY created_at DESC,id LIMIT 30`)
            .all(user,new Date().toISOString()).map(({id,texto})=>({id,value:{texto}}));
      const rows=search();
      if (!rows.length) throw invalid('Nenhum conteúdo disponível para esta busca.');
      context=rows.map(row=>row.value);
      source=()=>JSON.stringify(rows)===JSON.stringify(search());
    }
    if (!question && !context && !audio) throw invalid('Informe o texto para análise.');
    if (active.has(user)||active.size>=8) return res.sendStatus(429);
    const row=reserve.immediate(user,operation);
    if (!row) return res.status(429).json({error:'Cota das últimas 24 horas atingida.'});
    active.add(user);
    if (save===true && !proposal && !source && operation!=='image' && operation!=='feed') saving.add(user);
    try {
      const review=operation==='spam'||operation==='moderation';
      const terms=operation==='translate'?calendarTerms(question,context):[];
      const task=tasks[operation][1]+(terms.length?' Use este glossário obrigatório: '+terms.map(pair=>pair.join(' = ')).join(', ')+'.':'');
      let result=await provider.generate({schema:outputSchema(operation,context),task,question,context,audio,image:operation==='image'});
      if (res.destroyed || !accounts.valid(req.user) || (source&&!source()))
        return res.status(403).json({error:'A sessão, a permissão ou o conteúdo mudou. Confira os dados antes de tentar novamente.'});
      if (terms.some(([,day])=>!new RegExp('\\b'+day+'s?\\b','i').test(result.answer)))
        throw Error('Inconsistent weekday');
      if (review) result.answer=reviewAnswer(operation,result.answer);
      if (operation==='reply'||operation==='service') result=prepareDraft(operation,result.answer,question,context);
      if (proposal) result=proposal.review(result.answer);
      if (operation==='feed') result=feedSearch(db,user,result.answer);
      if (operation==='network') result=connections(db,user,result.answer,identity.openResume);
      if (saving.has(user) && result.answer)
        db.prepare('UPDATE root_usage SET result=? WHERE rowid=? AND user_id=?').run(vault.seal(result.answer,'ai:'+user),row,user);
      res.json(result);
    } catch {
      res.status(503).json({error:'O provedor não retornou uma resposta utilizável.'});
    } finally {active.delete(user);saving.delete(user);}
  });
}
