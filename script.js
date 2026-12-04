/* Somewhere Between You & Me — Supabase integration */
const SUPABASE_URL = "https://dxthwirjyyumsjhvjhbj.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_6KuSDBoODy-Gz5ZtZD5NmA_4dpx1Sje";
const BUCKET = "our-memories";
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const configured = SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_");
const db = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) : null;
let user = null, world = null, channel = null;

function msg(s, error=false) { $("appStatus").textContent=s; $("appStatus").classList.toggle("error-text",error); }
function ready() { if(!db){msg("Paste your Supabase Publishable Key in script.js first. Never use the service_role key.",true);return false;} if(!user){msg("Please sign in first.",true);return false;} if(!world){msg("Create a world or join using an invite code first.",true);return false;} return true; }
function showTab(name){document.querySelectorAll(".panel").forEach(x=>x.classList.toggle("active",x.id===name));document.querySelectorAll(".nav button").forEach(x=>x.classList.toggle("active",x.dataset.tab===name));}
window.showTab=showTab;
document.querySelectorAll(".nav button").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tab)));

async function authUI(){
  $("authPanel").hidden=!!user; $("worldPanel").hidden=!user;
  if(user)$("signedInAs").textContent="Signed in as "+user.email;
}
function code(){const a="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",b=crypto.getRandomValues(new Uint8Array(8));return [...b].map(x=>a[x%a.length]).join("");}
async function signUp(){
  if(!db)return ready();
  const email=$("authEmail").value.trim(),password=$("authPassword").value;
  if(!email||password.length<6)return msg("Enter an email and a password with at least 6 characters.",true);
  const {error}=await db.auth.signUp({email,password});
  msg(error?error.message:"Account created. If email confirmation is enabled, confirm your email before signing in.",!!error);
}
async function signIn(){
  if(!db)return ready();
  const {data,error}=await db.auth.signInWithPassword({email:$("authEmail").value.trim(),password:$("authPassword").value});
  if(error)return msg(error.message,true);
  user=data.user; await authUI(); await memberships();
}
async function signOut(){
  if(!db)return;
  await db.auth.signOut(); user=null;world=null;
  if(channel)await db.removeChannel(channel);channel=null;
  await authUI();clearViews();msg("Signed out.");
}
async function createWorld(){
  if(!user)return msg("Sign in first.",true);
  const {data:w,error}=await db.from("worlds").insert({name:$("worldName").value.trim()||"Somewhere Between You & Me",created_by:user.id,invite_code:code()}).select("*").single();
  if(error)return msg(error.message,true);
  const {error:e}=await db.from("world_members").insert({world_id:w.id,user_id:user.id});
  if(e)return msg("World created but membership failed: "+e.message,true);
  await setWorld(w);msg("Your shared world is ready. Share the invite code ♡");
}
async function joinWorld(){
  if(!user)return msg("Sign in first.",true);
  const {data,error}=await db.rpc("join_world",{p_invite_code:$("inviteCode").value.trim().toUpperCase()});
  if(error)return msg(error.message,true);
  const id=typeof data==="string"?data:data?.world_id;
  const {data:w,error:e}=await db.from("worlds").select("*").eq("id",id).single();
  if(e)return msg(e.message,true);
  $("inviteCode").value="";await setWorld(w);msg("You joined the shared world ♡");
}
async function memberships(){
  const {data:m,error}=await db.from("world_members").select("world_id").eq("user_id",user.id);
  if(error)return msg(error.message,true);
  if(!m?.length){world=null;$("activeWorld").hidden=true;$("worldChooser").hidden=false;return msg("Create a world or enter the other person's invite code.");}
  const {data:w,error:e}=await db.from("worlds").select("*").eq("id",m[0].world_id).single();
  if(e)return msg(e.message,true);await setWorld(w);
}
async function setWorld(w){
  world=w;$("worldChooser").hidden=true;$("activeWorld").hidden=false;
  $("activeWorldName").textContent=w.name||"Our little world";$("activeInviteCode").textContent=w.invite_code||"No code";
  await loadAll();subscribe();
}
async function copyInvite(){if(!world?.invite_code)return;try{await navigator.clipboard.writeText(world.invite_code);msg("Invite code copied ♡");}catch{msg("Invite code: "+world.invite_code);}}
function clearViews(){$("gallery").innerHTML="";$("inbox").innerHTML="";$("letterList").innerHTML="";$("plans").innerHTML="";}

async function loadPhotos(){
  const {data,error}=await db.from("photos").select("*").eq("world_id",world.id).order("created_at",{ascending:false});
  if(error)return msg(error.message,true);
  const items=await Promise.all((data||[]).map(async x=>{const {data:s}=await db.storage.from(BUCKET).createSignedUrl(x.storage_path,3600);return {...x,url:s?.signedUrl||""};}));
  $("gallery").innerHTML=items.length?items.map(x=>`<article class="tile memory">${x.url?`<img src="${x.url}" alt="Our memory">`:"<div class='small'>Photo unavailable</div>"}<div class="caption">${esc(x.caption||"A little memory ♡")}</div>${x.created_by===user.id?`<button class="secondary" data-photo="${esc(x.id)}" data-path="${esc(x.storage_path)}">Remove</button>`:""}</article>`).join(""):`<div class="tile small">Your memories will live here. Add your first photo above ♡</div>`;
}
async function addPhotos(){
  if(!ready())return;const files=[...$("photoInput").files];if(!files.length)return msg("Choose at least one photo first.",true);
  for(const f of files){
    if(!f.type.startsWith("image/"))continue;if(f.size>8*1024*1024){msg(f.name+" is larger than 8 MB.",true);continue;}
    const path=`${world.id}/${user.id}/${crypto.randomUUID()}-${f.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;
    const {error:e}=await db.storage.from(BUCKET).upload(path,f,{contentType:f.type});
    if(e){msg(e.message,true);continue;}
    const {error:r}=await db.from("photos").insert({
  world_id: world.id,
  created_by: user.id,
  uploaded_by: user.id,
  storage_path: path,
  caption: $("photoCaption").value.trim()
});
    if(r){await db.storage.from(BUCKET).remove([path]);msg(r.message,true);}
  }
  $("photoInput").value="";$("photoCaption").value="";await loadPhotos();msg("Memory added ♡");
}
async function deletePhoto(btn){
  const {error}=await db.from("photos").delete().eq("id",btn.dataset.photo).eq("created_by",user.id);
  if(error)return msg(error.message,true);await db.storage.from(BUCKET).remove([btn.dataset.path]);await loadPhotos();
}
async function loadMessages(){
  const {data,error}=await db.from("messages").select("*").eq("world_id",world.id).order("created_at",{ascending:false});
  if(error)return msg(error.message,true);
  $("inbox").innerHTML=data?.length?data.map(x=>`<article class="tile" style="margin:10px 0"><div class="small">A note from ${esc(x.sender_name||"Someone special")}</div><p class="message">${esc(x.body)}</p><div class="small">${esc(x.created_at?new Date(x.created_at).toLocaleString():"")}</div></article>`).join(""):`<div class="tile small">No letters yet. Leave the first one ♡</div>`;
}
async function sendMessage(){
  if(!ready())return;const body=$("messageInput").value.trim();if(!body)return msg("Write a little message first.",true);
  const {error}=await db.from("messages").insert({world_id:world.id,sender_id:user.id,sender_name:$("sender").value.trim()||user.email,body});
  if(error)return msg(error.message,true);$("messageInput").value="";await loadMessages();
}
async function loadLetters(){
  const {data,error}=await db.from("letters").select("*").eq("world_id",world.id).order("created_at",{ascending:true});
  if(error)return msg(error.message,true);
  $("letterList").innerHTML=data?.length?data.map((x,i)=>`<article class="tile" style="margin:10px 0"><h3>✉️ ${esc(x.title)}</h3><button class="secondary" data-open-letter="${i}">Open letter</button><div class="letter-body" id="letter-${i}">${esc(x.body)}</div></article>`).join(""):`<div class="tile small">Your sealed letters will appear here.</div>`;
}
async function saveLetter(){
  if(!ready())return;const title=$("letterTitle").value.trim(),body=$("letterBody").value.trim();if(!title||!body)return msg("Add a title and a letter first.",true);
  const {error}=await db.from("letters").insert({world_id:world.id,created_by:user.id,title,body});
  if(error)return msg(error.message,true);$("letterTitle").value="";$("letterBody").value="";await loadLetters();
}
async function loadPlans(){
  const {data,error}=await db.from("bucket_items").select("*").eq("world_id",world.id).order("created_at",{ascending:true});
  if(error)return msg(error.message,true);
  $("plans").innerHTML=data?.length?data.map(x=>`<div class="tile plan-row"><input type="checkbox" data-plan="${esc(x.id)}" ${x.is_done?"checked":""}><span class="plan-text ${x.is_done?"is-done":""}">${esc(x.title)}</span>${x.created_by===user.id?`<button class="secondary" data-remove-plan="${esc(x.id)}">×</button>`:""}</div>`).join(""):`<div class="tile small">Our someday list is waiting for its first dream ♡</div>`;
}
async function addPlan(){
  if(!ready())return;const title=$("planInput").value.trim();if(!title)return;
  const {error}=await db.from("bucket_items").insert({world_id:world.id,created_by:user.id,title,is_done:false});
  if(error)return msg(error.message,true);$("planInput").value="";await loadPlans();
}
async function updatePlan(id,is_done){const {error}=await db.from("bucket_items").update({is_done}).eq("id",id);if(error)msg(error.message,true);else await loadPlans();}
async function removePlan(id){const {error}=await db.from("bucket_items").delete().eq("id",id).eq("created_by",user.id);if(error)msg(error.message,true);else await loadPlans();}
async function loadAll(){await Promise.all([loadPhotos(),loadMessages(),loadLetters(),loadPlans()]);}
function subscribe(){
  if(channel)db.removeChannel(channel);
  channel=db.channel("our-world-"+world.id)
    .on("postgres_changes",{event:"*",schema:"public",table:"photos",filter:`world_id=eq.${world.id}`},loadPhotos)
    .on("postgres_changes",{event:"*",schema:"public",table:"messages",filter:`world_id=eq.${world.id}`},loadMessages)
    .on("postgres_changes",{event:"*",schema:"public",table:"letters",filter:`world_id=eq.${world.id}`},loadLetters)
    .on("postgres_changes",{event:"*",schema:"public",table:"bucket_items",filter:`world_id=eq.${world.id}`},loadPlans).subscribe();
}

/* Keep the original Championship surprise feature. */
$("win").addEventListener("click",()=>$("result").innerHTML=`<div style="font-size:42px">🏆🎉</div><h2>YOU DID IT!</h2><p>Congratulations! I hope you know how proud I am of you. All the hard work, practice, and effort deserve to be celebrated. Enjoy this moment, champion. I wish I could be there cheering the loudest. ♡</p><div class="script">Your biggest supporter, always.</div>`);
$("lose").addEventListener("click",()=>$("result").innerHTML=`<div style="font-size:42px">♡🏐</div><h2>I'm still so proud of you.</h2><p>The result doesn't change how amazing I think you are. You showed up, gave your best, and made memories along the way. Rest, take your time, and remember that you have someone cheering for you no matter what. ♡</p><div class="script">Your biggest supporter, always.</div>`);

$("signUp").addEventListener("click",signUp);$("signIn").addEventListener("click",signIn);$("signOut").addEventListener("click",signOut);
$("createWorld").addEventListener("click",createWorld);$("joinWorld").addEventListener("click",joinWorld);$("copyInvite").addEventListener("click",copyInvite);
$("switchWorld").addEventListener("click",()=>{world=null;$("activeWorld").hidden=true;$("worldChooser").hidden=false;});
$("addPhoto").addEventListener("click",addPhotos);$("gallery").addEventListener("click",e=>{const b=e.target.closest("[data-photo]");if(b&&ready())deletePhoto(b);});
$("sendMessage").addEventListener("click",sendMessage);$("saveLetter").addEventListener("click",saveLetter);
$("letterList").addEventListener("click",e=>{const b=e.target.closest("[data-open-letter]");if(!b)return;const el=$("letter-"+b.dataset.openLetter),open=el.style.display==="block";el.style.display=open?"none":"block";b.textContent=open?"Open letter":"Close letter";});
$("addPlan").addEventListener("click",addPlan);$("plans").addEventListener("change",e=>{const b=e.target.closest("[data-plan]");if(b&&ready())updatePlan(b.dataset.plan,b.checked);});
$("plans").addEventListener("click",e=>{const b=e.target.closest("[data-remove-plan]");if(b&&ready())removePlan(b.dataset.removePlan);});

(async function init(){
  if(!db){$("connectionStatus").textContent="Setup needed";$("authPanel").hidden=false;$("worldPanel").hidden=true;msg("Paste your Supabase Publishable Key in script.js. Never use service_role.",true);return;}
  $("connectionStatus").textContent="Secure connection";
  const {data}=await db.auth.getSession();user=data.session?.user||null;await authUI();if(user)await memberships();
  db.auth.onAuthStateChange(async(_event,session)=>{user=session?.user||null;await authUI();if(user)await memberships();else{world=null;if(channel)db.removeChannel(channel);clearViews();}});
})();
