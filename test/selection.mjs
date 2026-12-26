// Development only. CI and delivery always run the complete suites.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const words=s=>s.split(" ").filter(Boolean);
const full=[
  ["--prefix","client","run","typecheck"],["test"],["--prefix","mobile","test"],
  ["--prefix","mobile","run","sync"],["--prefix","client","run","e2e"],["run","test:load"],
];
// Match narrowly. A new module or shared entry point falls back to full.
const suites=[
  [/^server\/src\/export-postgres\.js$|^server\/scripts\/check-postgres\.mjs$/, "postgres"],
  [/^server\/src\/(?:channel-checkout|space-subscriptions|plans|stripe-checkout)\.js$/, "channel-checkout spaces stripe-checkout"],
  [/^server\/src\/(?:file-replicas|replica-stream)\.js$/, "file-replicas security"],
  [/^server\/src\/(?:text-edits|document-preview)\.js$/, "text-edits document-preview api"],
  [/^server\/src\/(?:message-actions|message-replies|message-search|message-pages)\.js$/, "message-actions message-body api"],
  [/^server\/src\/(?:spaces|space-(?:extensions|live|tools|transfer))\.js$/, "spaces space-extensions channel-checkout"],
  [/^server\/src\/(?:notifications|notification-preferences|android-push)\.js$/, "android-push api identity spaces"],
  [/^server\/src\/i18n\/[^/]+\.json$/, "i18n api"],
  [/^client\/src\/(?:Space(?:s|Tools|Extensions|Live)|space-english)\.(?:js|jsx)$/, "", "spaces space-extensions stripe-checkout"],
  [/^client\/src\/(?:Profile(?:Identity|Share|Network)|pages\/Profile)\.jsx$/, "", "profile-language identity minors ui"],
  [/^client\/src\/(?:RegionMap|Nearby|mapEnglish|pages\/Discover)\.(?:js|jsx)$/, "", "map-language identity minors"],
  [/^client\/src\/(?:ChatMedia|ChatAttachments|ChatSticker)\.jsx$/, "", "chat-media chat-media-language ui"],
  [/^client\/src\/(?:Videos|FileAudioPreview|media-english)\.(?:js|jsx)$/, "", "media media-language"],
  [/^client\/src\/(?:LibraryTools|LibraryPanel|FileVersions|TextEdits|libraryEnglish|pages\/Library)\.(?:js|jsx)$/, "", "library-language file-versions text-edits ui"],
  [/^client\/src\/(?:Assistant|Preferences|FirstSteps)\.jsx$/, "", "assistant module-language interaction ui"],
  [/^client\/src\/(?:pages\/Notifications|NotificationPreferences|notificationText)\.(?:js|jsx)$/, "", "notification-language ui"],
  [/^client\/src\/(?:CommentShare|CommentThreads|ImageAltField|SavedPosts)\.jsx$/, "", "social-language feed-language feed ui"],
  [/^client\/src\/(?:PostDraft|PostEdit|PostExtras|FeedMutes|FeedOptions|pages\/Feed)\.jsx$/, "", "feed feed-language social-language ui"],
];

export function plan(paths,force=false,exists=path=>existsSync(resolve(root,path))) {
  const server=new Set(),client=new Set(),specs=new Set(),other=new Set();
  const all=()=>({full:true,commands:full});
  if (force) return all();
  for (const file of paths) {
    if (file==="IMPLEMENTATION_STATUS.md") {other.add("status");continue;}
    if (file.endsWith(".md")) continue;
    if (file==="test/pilot.test.mjs") {other.add("test:pilot");continue;}
    if (/^mobile\/test\/[\w.-]+\.test\.mjs$/.test(file) && exists(file)) {other.add("mobile");continue;}
    if (/^(?:server\/test|client\/src\/test)\/[\w-]+\.test\.jsx?$/.test(file) && exists(file)) {
      (file.startsWith("client/")?client:server).add(file);
      continue;
    }
    if (/^client\/e2e\/[\w-]+\.spec\.js$/.test(file) && exists(file)) {
      specs.add(file.slice("client/".length));
      continue;
    }
    const match=suites.find(([pattern])=>pattern.test(file));
    if (!match || !exists(file)) return all();
    for (const key of words(match[1])) server.add("server/test/"+key+".test.js");
    if (match[2]) {
      for (const key of words(match[2])) client.add("client/src/test/"+key+".test.jsx");
      client.add("client/src/test/translation-coverage.test.js");
    }
  }
  if ([...server,...client].some(file=>!exists(file))) return all();
  const commands=[];
  if (other.has("status")) commands.push(["run","status"]);
  if (server.size) commands.push(["node","server","--test",...[...server].sort().map(p=>p.slice(7))]);
  if (client.size) commands.push(["node","client","--loader","./src/test/jsx-loader.js","--test",...[...client].sort().map(p=>p.slice(7))]);
  if (other.has("mobile")) commands.push(["--prefix","mobile","test"]);
  if (specs.size || other.has("test:pilot")) commands.push(["run","build"]);
  if (other.has("test:pilot")) commands.push(["run","test:pilot"]);
  if (specs.size) commands.push(["--prefix","client","run","e2e","--",...[...specs].sort()]);
  return {full:false,commands};
}

export function changed(base="HEAD",cwd=root,env=process.env) {
  const git=(...args)=>execFileSync("git",args,{cwd,env,encoding:"utf8",maxBuffer:8*1024*1024});
  const ref=git("rev-parse","--verify","--end-of-options",base+"^{commit}").trim();
  return (git("diff","--name-only","-z","--no-renames",ref,"--")+
    git("ls-files","--others","--exclude-standard","-z")).split("\0").filter(Boolean);
}

function main(args) {
  let since,force=false,list=false;
  for(let i=0;i<args.length;i++) {
    if(args[i]==="--list") list=true;
    else if(args[i]==="--full") force=true;
    else if(args[i]==="--since" && args[i+1] && !args[i+1].startsWith("-")) since=args[++i];
    else throw Error("Use --list, --full ou --since <commit>.");
  }
  const result=plan(force?[]:changed(since),force);
  console.log(result.full?"Regressão completa":result.commands.length?"Testes relacionados":"Sem mudanças executáveis.");
  for(const step of result.commands) {
    const direct=step[0]==="node";
    const cwd=direct?resolve(root,step[1]):root;
    console.log(direct?step[1]+" → node "+step.slice(2).join(" "):"npm "+step.join(" "));
    if (list) continue;
    if (!direct && !process.env.npm_execpath) throw Error("Execute pelo npm na raiz.");
    const task=spawnSync(process.execPath,direct?step.slice(2):[process.env.npm_execpath,...step],{cwd,stdio:"inherit"});
    if (task.error) throw task.error;
    if (task.status!==0) {process.exitCode=task.status??1;break;}
  }
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main(process.argv.slice(2));
