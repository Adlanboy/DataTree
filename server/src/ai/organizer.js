import { randomUUID } from "node:crypto";
import { limiter } from "../security/transport.js";

export const organizeTask = 'Organize os arquivos em pastas existentes. Retorne somente JSON com o campo moves, uma lista de pares de dois inteiros. Cada par contém primeiro o índice do arquivo e depois o índice da pasta. Os índices começam em zero. Use apenas os índices fornecidos. Sugira até 20 mudanças, sem repetir arquivos. Omita itens ambíguos ou já organizados. Retorne moves vazio se necessário.';

export function installOrganizer(app,{db,auth,invalid,moveOwnedFiles}) {
  // The model gets numbered labels only. Both original and target must remain unshared.
  const columns = "id,original_name name,stored_name,folder,tags,size_bytes bytes,visibility,created_at";
  const recent = db.prepare(`SELECT ${columns} FROM files WHERE owner_id=? ORDER BY created_at DESC,id LIMIT 80`);
  const current = db.prepare(`SELECT ${columns} FROM files WHERE owner_id=? AND id=?`);
  const folders = db.prepare("SELECT name FROM library_folders WHERE owner_id=? ORDER BY name LIMIT 80");
  const exists = db.prepare("SELECT 1 FROM library_folders WHERE owner_id=? AND name=?");
  const shared = db.prepare(`SELECT 1 FROM file_grants WHERE owner_id=? AND
    (folder=? OR substr(?,1,length(folder)+1)=folder||'/') LIMIT 1`);
  const safe = (user,folder) => typeof folder==="string" && !shared.get(user,folder,folder);
  const plans = new Map();
  const valid = (user,{file,to}) => safe(user,file.folder) && safe(user,to) && exists.get(user,to)
    && JSON.stringify(current.get(user,file.id))===JSON.stringify(file);

  const apply=db.transaction((user,moves)=>{
    if (!moves.every(move=>valid(user,move))) return false;
    for (const {file,to} of moves)
      if (!moveOwnedFiles(user,[file.id],to)) throw invalid("Nenhuma mudança aplicada. Refaça a proposta.");
    return true;
  });
  app.post("/api/assistant/organize",auth,limiter(15,60000,req=>req.user.id),(req,res)=>{
    const user=req.user.id;
    const {planId,selected,confirm}=req.body||{};
    if (confirm!==true || !Array.isArray(selected) || !selected.length || selected.length>20
        || selected.some(i=>!Number.isInteger(i)||i<0) || new Set(selected).size!==selected.length)
      throw invalid("Selecione as movimentações e confirme.");
    const plan=plans.get(user);
    if (!plan || plan.id!==planId || plan.expires<=Date.now())
      return res.status(409).json({error:"Proposta expirada ou indisponível. Gere uma nova proposta."});
    if (selected.some(i=>i>=plan.moves.length)) throw invalid("Seleção inválida.");
    plans.delete(user);
    if (!apply.immediate(user,selected.map(i=>plan.moves[i])))
      return res.status(409).json({error:"A biblioteca mudou. Nenhum arquivo foi movido. Gere uma nova proposta."});
    res.json({moved:selected.length});
  });

  return user=>{
    const files=recent.all(user).filter(file=>safe(user,file.folder));
    const destinations=folders.all(user).map(row=>row.name).filter(name=>safe(user,name)).slice(0,40);
    if (!files.length || !destinations.length) throw invalid("Inclua arquivos e crie uma pasta sem compartilhamento na biblioteca.");
    const context={
      arquivos:files.map(({name,folder,tags},i)=>[i,name.slice(0,90),folder.slice(0,50),(tags||"").slice(0,50)]),
      pastas:destinations.map((name,i)=>[i,name.slice(0,100)])
    };
    function review(answer) {
      const {moves}=JSON.parse(answer);
      if (!Array.isArray(moves)||moves.length>20) throw Error("Formato inválido");
      const seen=new Set(),changes=[];
      for (const pair of moves) {
        if (!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isInteger)) throw Error("Formato inválido");
        const [index,target]=pair;
        const file=files[index],to=destinations[target];
        if (!file||!to||seen.has(index)) throw Error("Índice inválido");
        seen.add(index);
        if (file.folder!==to) changes.push({file,to});
      }
      if (!changes.length) return {moves:[]};
      const id=randomUUID(),expires=Date.now()+600000;
      if (plans.size>=512) plans.delete(plans.keys().next().value);
      plans.set(user,{id,expires,moves:changes});
      setTimeout(()=>{if (plans.get(user)?.id===id) plans.delete(user);},600000).unref();
      return {planId:id,expires,moves:changes.map(({file,to})=>({name:file.name,bytes:file.bytes,from:file.folder,to}))};
    }
    return {context,review};
  };
}
