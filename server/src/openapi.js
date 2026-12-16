const anonymous=/^\/api\/(health$|ready$|auth\/|public\/|avatars\/|shared-files\/|v1\/spaces$)/;
const id = {type:'string',minLength:1,maxLength:100};
const login = {email:{type:'string',format:'email'},password:{type:'string',format:'password',writeOnly:true}};
const schemas={
  '/api/auth/appeal':[{...login,message:{type:'string',maxLength:1500}},{otp:{type:'string',writeOnly:true}}],
  '/api/auth/appeal/status':[login,{otp:{type:'string',writeOnly:true}}],
  '/api/appeals/{id}':[{decision:{type:'string',maxLength:500}},{shareDecision:{type:'boolean',default:false}}],
  '/api/auth/login':[login,{otp:{type:'string',pattern:'^[0-9]{6}$'}}],
  '/api/auth/register':[{...login,name:id,username:id},{inviteCode:id}],
  '/api/messages':[{to:id},{text:{type:'string'},replyToId:id,attachmentFileId:id,ttl:{type:'integer'}}],
  '/api/files/upload':[{file:{type:'string',format:'binary'}},{visibility:{enum:['private','public','followers']}}],
  '/api/assistant/organize':[{planId:id,confirm:{const:true},selected:{type:'array',minItems:1,maxItems:20,uniqueItems:true,items:{type:'integer',minimum:0,maximum:19}}}],
  '/api/assistant':[{operation:id,provider:{type:'string',format:'uri'},consent:{type:'boolean'}},{contactId:id,fileId:id,question:{type:'string',maxLength:3000},save:{type:'boolean'}}],
};

export function openapi(app,flags={}) {
  const paths={};
  for(const {route} of app.router.stack) {
    if (typeof route?.path!=='string' || !route.path.startsWith('/api/')) continue;
    const url=route.path.replace(/:(\w+)/g,'{$1}');
    if ((flags.signup===false && url==='/api/auth/register') ||
        (flags.assistant===false && /^\/api\/assistant(?:\/|$)/.test(url)) ||
        (flags.calls===false && /^\/api\/calls(?:\/|$)/.test(url))) continue;
    const parameters=Array.from(url.matchAll(/\{(\w+)\}/g),m=>({name:m[1],in:'path',required:true,schema:id}));
    const operations=paths[url]??={};
    for (const method of Object.keys(route.methods)) {
      const stream=method==='get' && url.includes('/stream');
      const operation=operations[method]={
        tags:[url.split('/')[2]],summary:method.toUpperCase()+' '+url,
        security:anonymous.test(url)?[]:[stream?{mediaCookie:[]}:{bearer:[]}],
        parameters,responses:{'2XX':{description:'Operação aceita'},default:{description:'Requisição recusada ou serviço indisponível'}}
      };
      if(stream) operation.parameters=parameters.concat({name:'Range',in:'header',schema:{type:'string'}});
      if (['post','patch'].includes(method) && schemas[url]) {
        const [required,optional]=schemas[url];
        const type=required.file?'multipart/form-data':'application/json';
        operation.requestBody={required:true,content:{[type]:{schema:{type:'object',required:Object.keys(required),properties:{...required,...optional}}}}};
      }
    }
  }
  return {openapi:'3.1.0',info:{title:'DataTree',version:'2.0.0',description:'Rotas ativas desta instância. Corpo documentado nos fluxos principais.'},
    components:{securitySchemes:{bearer:{type:'http',scheme:'bearer',bearerFormat:'JWT'},mediaCookie:{type:'apiKey',in:'cookie',name:'dt_stream'}}},paths};
}
