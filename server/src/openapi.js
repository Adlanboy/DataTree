const anonymous=/^\/api\/(health$|ready$|auth\/|public\/|avatars\/|shared-files\/|v1\/spaces$)/;
const id = {type:'string',minLength:1,maxLength:100};
const login = {email:{type:'string',format:'email'},password:{type:'string',format:'password',writeOnly:true}};
const otp={type:'string',pattern:'^[0-9]{6}$',writeOnly:true};
const code={type:'string',writeOnly:true,description:'Código de uso único enviado ao email da conta.'};
const passkey={key:id,response:{type:'object',writeOnly:true}};
const provider={type:'string',format:'uri',description:'Origem exibida pelo servidor.'};
const cents={type:'integer',minimum:0,maximum:1000000};
const schemas={
  'post /api/me/identity-proof':[{consent:{const:true}},{ageConsent:{type:'boolean',default:false}}],
  'put /api/me/identity-proof':[{proof:{type:'string',minLength:1,maxLength:4096,writeOnly:true}}],
  '/api/me/chat-key':[{publicKey:{type:'string',maxLength:8192}}],
  '/api/messages/{contact}/sealed':[
    {nonce:{type:'string',pattern:'^[a-f0-9]{32}$'},ciphertext:{type:'string',maxLength:32768}},
    {attachment:{type:'string',maxLength:393216},expiresAt:{type:'string',format:'date-time',description:'UTC ISO com milissegundos. Até 24 horas no futuro.'}}
  ],
  '/api/messages/{contact}/schedule':[{text:{type:'string',minLength:1,maxLength:5000},sendAt:{type:'string',format:'date-time'}}],
  '/api/spaces/{spaceId}/subscription/price':[{cents}],
  '/api/spaces/{spaceId}/subscription':[{}, {cents,creatorId:id}],
  '/api/spaces/account/checkout':[{plan:{enum:['free','plus','business']},extraGiB:{enum:[0,5,20]}}],
  '/api/auth/recover':[{email:login.email}],
  '/api/auth/reset':[{...login,code},{otp}],
  '/api/auth/passkey':[passkey,{otp}],
  '/api/auth/google':[{credential:{type:'string',writeOnly:true}},{otp}],
  '/api/me/security/verify':[{}, {code}],
  '/api/me/security/otp/start':[{password:login.password}],
  '/api/me/security/otp/enable':[{otp}],
  '/api/me/security/otp/disable':[{password:login.password,otp}],
  '/api/me/security/passkey/options':[{password:login.password},{otp}],
  '/api/me/security/passkey':[passkey],
  '/api/me/security/passkey/{id}':[{password:login.password},{otp}],
  '/api/me/security/google':[{password:login.password},{otp,credential:{type:'string',writeOnly:true},unlink:{type:'boolean'}}],
  '/api/upload-parts/{key}':[{name:{type:'string',minLength:1,maxLength:255},type:{type:'string'},size:{type:'integer',minimum:1,maximum:52428800}}],
  '/api/files/{id}/share':[{hours:{enum:[1,24,168]}},{password:login.password,replace:{type:'boolean'}}],
  '/api/shared-files/{token}':[{password:login.password}],
  '/api/assistant/video-captions':[{fileId:id,provider,consent:{const:true}}],
  '/api/assistant/contacts/{id}':[{allow:{type:'boolean'}},{provider}],
  '/api/auth/appeal':[{...login,message:{type:'string',maxLength:1500}},{otp:{type:'string',writeOnly:true}}],
  '/api/auth/appeal/status':[login,{otp:{type:'string',writeOnly:true}}],
  '/api/appeals/{id}':[{decision:{type:'string',maxLength:500}},{shareDecision:{type:'boolean',default:false}}],
  '/api/auth/login':[login,{otp}],
  '/api/auth/register':[{...login,name:id,username:id},{inviteCode:id}],
  '/api/messages':[{to:id},{text:{type:'string'},replyToId:id,attachmentFileId:id,ttl:{type:'integer'}}],
  '/api/files/upload':[{file:{type:'string',format:'binary'}},{visibility:{enum:['private','public','followers']}}],
  '/api/assistant/organize':[{planId:id,confirm:{const:true},selected:{type:'array',minItems:1,maxItems:20,uniqueItems:true,items:{type:'integer',minimum:0,maximum:19}}}],
  '/api/assistant':[{operation:id,provider,consent:{const:true}},{messageId:id,contactId:{anyOf:[id,{type:'null'}]},fileId:{anyOf:[id,{type:'null'}]},question:{type:'string',maxLength:3000},save:{type:'boolean'}}],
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
        operationId:method+'_'+url.slice(5).replace(/[{}]/g,'').replace(/[^a-zA-Z0-9]/g,'_'),
        tags:[url.split('/')[2]],summary:method.toUpperCase()+' '+url,
        security:anonymous.test(url)?[]:[stream?{mediaCookie:[]}:{bearer:[]}],
        parameters,responses:{'2XX':{description:'Operação aceita'},default:{description:'Requisição recusada ou serviço indisponível'}}
      };
      if (method==='delete' && url==='/api/spaces/{spaceId}/subscription') {
        operation.requestBody={required:false,description:'Envie o preço e a validade vistos ao confirmar. Clientes antigos podem omitir o corpo.',
          content:{'application/json':{schema:{type:'object',required:['expiresAt','cents'],properties:{
            expiresAt:{type:'string',format:'date-time'},cents
          }}}}};
        operation.responses['409']={description:'Assinatura alterada desde a consulta.'};
      }
      if (method==='post' && url==='/api/messages/{contact}/schedule') {
        operation.parameters=parameters.concat({name:'X-Message-Key',in:'header',required:true,
          schema:{type:'string',pattern:'^[a-f0-9]{32}$'}});
      }
      if (method==='get' && url==='/api/messages/{contact}/keys') operation.parameters=parameters.concat({
        name:'messageId',in:'query',schema:id,description:'Revalida uma mensagem protegida e devolve o nonce se ainda estiver acessível.'});
      if (method==='get' && url==='/api/spaces/account') operation.parameters=[{name:'passes',in:'query',
        description:'Inclui assinaturas próprias e totais por canal apenas no ambiente de teste.',schema:{type:'string',enum:['1']}}];
      if (method==='get' && url==='/api/v1/spaces') operation.parameters=[{name:'before',in:'query',schema:id}];
      if ((stream && url.endsWith('/stream')) || (method==='get' && url==='/api/files/{id}/download')) {
        operation.parameters=parameters.concat({name:'Range',in:'header',schema:{type:'string'},example:'bytes=0-1023'});
        operation.responses['206']={description:'Intervalo solicitado, com Content-Range e tamanho em bytes.'};
        operation.responses['416']={description:'Intervalo inválido ou indisponível.'};
      }
      const body=schemas[method+' '+url] ?? schemas[url];
      if (method==='put' && url==='/api/upload-parts/{key}/{offset}') {
        operation.requestBody={required:true,description:'Bloco sem compressão de 1 MiB ou restante do arquivo.',
          content:{'application/octet-stream':{schema:{type:'string',format:'binary'}}}};
      } else if (body && (['post','patch','put'].includes(method) ||
          (method==='delete' && url==='/api/me/security/passkey/{id}'))) {
        const [required,optional]=body;
        const type=required.file?'multipart/form-data':url==='/api/shared-files/{token}'?'application/x-www-form-urlencoded':'application/json';
        const schema={type:'object',required:Object.keys(required),properties:{...required,...optional}};
        if(url==='/api/assistant/contacts/{id}') schema.allOf=[{if:{properties:{allow:{const:true}}},then:{required:['provider']}}];
        if(url==='/api/spaces/{spaceId}/subscription') schema.allOf=[{
          if:{required:['cents'],properties:{cents:{minimum:1}}},then:{required:['creatorId']}
        }];
        operation.requestBody={required:!!schema.required.length,content:{[type]:{schema}}};
      }
    }
  }
  return {openapi:'3.1.0',info:{title:'DataTree',version:'2.0.0',description:'Rotas ativas desta instância. Corpo documentado nos fluxos principais.'},
    components:{securitySchemes:{bearer:{type:'http',scheme:'bearer',bearerFormat:'JWT'},mediaCookie:{type:'apiKey',in:'cookie',name:'dt_stream'}}},paths};
}
