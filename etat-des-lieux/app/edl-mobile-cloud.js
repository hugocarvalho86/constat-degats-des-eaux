/* État des lieux (appli Android) : compte par code e-mail, achat Google Play d'une sauvegarde (un logement = un bail), synchro et restauration.
   Revu le 15/12/2026 (revue du travail de Codex) :
   - rien n'est envoyé sans achat actif vérifié par le serveur (droits lus avec status=eq.active) ;
   - la synchro compare avec la version en ligne avant d'écrire : la plus récente gagne, l'autre est gardée une fois (payload.previous) ;
   - la session n'est effacée que sur un refus du serveur (400/401), jamais faute de réseau ;
   - achats Google Play repris au démarrage et au retour dans l'appli ; jeton gardé tant que la consommation n'est pas faite ;
   - « sans pub » : compte connecté + droit actif vérifié il y a moins de 7 jours ;
   - suppression du compte dans l'appli.
   Revu le 16/12/2026 (décisions de Hugo) : contact vitfix.applis@gmail.com ; le lien du bail est posé par le serveur
   (plus d'écriture du client sur edl_leases) ; un refus définitif du serveur (taille, limite de versions, droits)
   arrête les nouveaux essais avec un message clair ; « remboursé sous 3 jours » seulement si le serveur le confirme.
   Version 1.7 (22/12/2026, règles validées par Hugo) : premier logement gratuit avec un compte (gardé sur le téléphone seulement), 6,99 € par logement ensuite.
   Le moteur appelle canOpen avant l'étape 3 et gate quand le logement n'est pas ouvert. Un logement ouvert ne se referme jamais sur ce téléphone
   (hors connexion, déconnexion, remboursement). La sauvegarde en ligne fait partie de l'achat : plus de case d'accord à cocher. */
// Site vitfix.fr (window.EDL_WEB, posé par build-edl-web.cjs) : même compte, même logement gratuit ; l'achat se fait seulement dans l'appli Android.
(()=>{'use strict';const NAT=!!window.Capacitor&&window.Capacitor.getPlatform()!=='web',WEB=!NAT&&window.EDL_WEB===true;if(!window.ATTEST_EDL_CLOUD||!NAT&&!WEB)return;
const c=window.EDL_CLOUD_CONFIG||{},root=String(c.url||'').replace(/\/+$/,''),key=c.publishableKey||'',pid='sauvegarde_logement';
const P=NAT&&window.Capacitor.Plugins||{},np=P.NativePurchases;
const SES='edl_cloud_auth_session_v1',mk='edl_cloud_lease_',NOADS='edl_cloud_noads_v1',OLDADS='edl_cloud_has_active_backup_v1';
const BEFORE='edl_avant_restauration_v1';                                   // état des lieux remplacé par la dernière restauration (écrit par le moteur)
const PEND='edl_cloud_pending_play_v2',OLDPEND='edl_cloud_pending_play_purchase',INTENT='edl_cloud_buy_intent_v1',REFUSED='edl_cloud_refused_play_v1';
const LOCAL='edl_cloud_local_v1',ARCH='edl_cloud_archived_v1',WEEK=7*864e5;
const DELETE_URL='https://vitfix.fr/etat-des-lieux/supprimer-mon-compte/',CONTACT='vitfix.applis@gmail.com',PRIVACY_URL='https://vitfix.fr/etat-des-lieux/confidentialite.html';
const HOMES='edl_homes_v1',MAIL='edl_cloud_login_email_v1',EXAM=String(c.examEmail||'').toLowerCase();
// email : gardé sur l'appareil entre l'envoi et la saisie du code (Android peut fermer l'appli pendant la lecture du mail)
let panel,email='',busy=false,gateOn=false,gateSeq=0;try{email=localStorage.getItem(MAIL)||''}catch(_){}
function setEmail(v){email=v;try{if(v)localStorage.setItem(MAIL,v);else localStorage.removeItem(MAIL)}catch(_){}}
// Textes écrits pour le téléphone, affichés dans un navigateur
const W=t=>WEB?String(t).replace(/sur (?:ce|le) téléphone/g,'dans ce navigateur').replace(/(?:de ce|du) téléphone/g,'de ce navigateur').replace(/que ce téléphone/g,'que ce navigateur'):t;
const PLAY_URL='https://play.google.com/store/apps/details?id=fr.vitfix.etatdeslieux'; const openTab=window.open.bind(window);              // pris avant app.js, dont la fonction open() remplace window.open
const $=s=>document.querySelector(s),esc=s=>String(s==null?'':s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const jget=(k,def)=>{try{const v=JSON.parse(localStorage.getItem(k)||'null');return v==null?def:v}catch(_){return def}};
const jset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}};
const fmt=t=>{const x=new Date(t);return isNaN(x)?'':x.toLocaleDateString('fr-FR')+' à '+x.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})};
const newRev=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,10);
// Empreinte d'un état (sans l'étape affichée) : sert à savoir si l'utilisateur a vraiment modifié quelque chose
const hash=st=>{const s=JSON.stringify(st,(k,v)=>k==='_step'?undefined:v)||'';let a=0x811c9dc5,b=0x9e3779b1^s.length;for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);a=Math.imul(a^ch,16777619);b=Math.imul(b^ch,2246822507)}return (a>>>0).toString(16)+(b>>>0).toString(16)};
// Même version signée, déjà archivée en entier : même contenu (sans l'étape affichée, ni « Autres destinataires » absent du PDF, ni les photos d'autres versions _phMasq) et mêmes photos. L'empreinte seule ne suffit pas : elle dépend de l'ordre des clés, que la base ne garde pas
const canon=st=>JSON.stringify(st,(k,v)=>k==='_step'||k==='mailto'||k==='_phMasq'?undefined:v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(x=>[x,v[x]])):v);
const sameSigned=(p,m)=>!!p.archived&&!!p.state&&canon([p.state,(p.photos||[]).map(x=>x.id).sort()])===canon([m.payload||{},(m.photos||[]).map(x=>x.id).sort()]);
const srcOf=d=>d&&(d.phase==='sortie'&&d.refId?d.refId:d.edlId);
function msg(s){let n=$('#edl-cloud-notice');if(!n){n=document.createElement('div');n.id='edl-cloud-notice';n.setAttribute('role','status');n.style.cssText='position:fixed;left:12px;right:12px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:2147482000;background:#fff8cc;color:#111;border:1px solid #d6bd39;border-radius:10px;padding:12px;font:14px/1.4 system-ui';document.body.appendChild(n)}n.textContent=W(s);clearTimeout(n._t);n._t=setTimeout(()=>n.remove(),9000)}

/* Réseau : délai maximum sur chaque appel (30 s, 120 s pour les fichiers) */
async function tfetch(url,opt={},ms=30000){const ac=new AbortController(),t=setTimeout(()=>ac.abort(),ms);try{return await fetch(url,{...opt,signal:ac.signal})}finally{clearTimeout(t)}}
async function api(path,opt={},token='',ms=30000){if(!root||!key)throw Error('Service de compte non configuré.');const h=new Headers(opt.headers||{});h.set('apikey',key);h.set('Authorization','Bearer '+(token||key));if(opt.body&&!(opt.body instanceof Blob)&&!h.has('Content-Type'))h.set('Content-Type','application/json');const r=await tfetch(root+path,{...opt,headers:h},ms),d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(d.message||d.msg||d.error_description||d.error||'Service indisponible.');e.status=r.status;e.code=d.code||'';e.body=d;throw e}return d}
const qs=o=>new URLSearchParams(o).toString();
// Refus définitif de la base (contrainte de taille ou de nombre de versions, règle d'accès) ou envoi trop gros : réessayer ne changerait rien
const refusedByServer=x=>!!x&&(x.code==='23514'||x.code==='42501'||x.status===413);
const tooBig=x=>/payload_size/.test(String(x&&x.message||''))||!!x&&x.status===413;

/* Session */
function ss(){return jget(SES,null)}
function saveSes(s){if(!s||!s.access_token||!s.refresh_token)return null;s.expires_at=s.expires_at||Math.floor(Date.now()/1000)+Number(s.expires_in||3600);jset(SES,s);return s}
function clearSession(){localStorage.removeItem(SES);localStorage.removeItem(NOADS);localStorage.removeItem(OLDADS)}
let refreshing=null;
// null si pas de session ou si le réseau manque (la session est alors gardée) ; effacée seulement si le serveur refuse le jeton (400/401)
async function ses(){const s=ss();if(!s)return null;if(Number(s.expires_at||0)>=Date.now()/1000+60)return s;
 if(!refreshing)refreshing=(async()=>{try{return saveSes(await api('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:s.refresh_token})}))}catch(x){if(x.status===400||x.status===401){clearSession();return null}throw x}finally{refreshing=null}})();
 try{return await refreshing}catch(_){return null}}
const uid=()=>{const s=ss();return s&&s.user&&s.user.id||''};

/* Logements achetés (droit actif) connus sur cet appareil, par compte */
function map(src){const v=jget(mk+src,null);return v&&v.leaseId&&(!v.uid||v.uid===uid())?v.leaseId:''}
function setMap(src,leaseId){jset(mk+src,{leaseId,uid:uid()})}
function clearMaps(only){for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k&&k.startsWith(mk)&&(!only||!only.has(k.slice(mk.length)))){const v=jget(k,null);if(!v||!v.uid||v.uid===uid())localStorage.removeItem(k)}}}

/* Logements ouverts sur ce téléphone (edl_homes_v1) :
   legacy : commencés avant la version 1.7 (gratuits) ; opened : ouverts par un compte (gratuit ou acheté) ; done : états des lieux dont un PDF a été produit ;
   spare : ouverts puis laissés de côté (l'utilisateur a finalement repris une entrée), pour le prochain logement ; free : logement gratuit pris par chaque compte ;
   unsent : PDF du logement gratuit produits, pas encore signalés au serveur ;
   lock : adresse et locataires de chaque logement, d'après ses PDF (blocage du 24/12/2026, plus bas). */
const jarr=k=>{const a=jget(k,[]);return Array.isArray(a)?a:[]},archIds=()=>new Set(jarr('edl_entrees_v1').map(x=>x&&x.edlId));
const H=(()=>{const v=jget(HOMES,null),o={v:1,legacy:[],opened:[],done:[],spare:[],free:{},unsent:[],lock:null};if(v&&v.v===1)return{...o,...v};
 // premier lancement de la 1.7 : l'état des lieux en cours et les entrées déjà faites restent gratuits. _step est l'étape affichée, pas la plus avancée.
 const L=archIds();for(const k of ['attest_edl_v1',BEFORE]){const d=jget(k,null);if(d&&(Number(d._step)>=1||String(d.logadr||'').trim()||Array.isArray(d.rooms))){L.add(d.edlId);L.add(d.refId)}}
 o.legacy=[...L].filter(Boolean);jset(HOMES,o);return o})();
const saveHomes=()=>jset(HOMES,H);
function openHome(id){if(id&&!H.opened.includes(id)){H.opened.push(id);saveHomes()}}
function markDone(id){if(id&&!H.done.includes(id)){H.done.push(id);saveHomes()}}
function isOpen(id){if(!id)return false;if(H.legacy.includes(id)||H.opened.includes(id))return true;if(map(id)){openHome(id);return true}return false}
function canOpen(d){const id=srcOf(d);if(!isOpen(id))return false;if(sameHome(id,d))return true;
 if(Number(d._step)>=2)msg('L’adresse ou le locataire a changé : touchez « Suivant » pour choisir la suite.');return false}

/* Un logement ouvert (gratuit ou payé) vaut pour une adresse et un locataire, entrée et sortie comprises : après le premier PDF, il ne sert plus à un autre (décision de Hugo du 24/12/2026).
   Même adresse : un locataire connu suffit (faute, nom de mariage, colocataire ajouté ou parti). Adresse corrigée (même rue) : tous les locataires doivent être connus.
   H.lock[id] : adresse et locataires du dernier PDF, noms = tous les locataires des PDF, doc = date, type et bailleur du dernier PDF ; libre = réutilisé avant ce blocage, jusqu'au PDF suivant. */
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/œ/g,'oe').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Nombre de fautes entre deux textes ; deux lettres inversées comptent pour une
function dist(a,b){const D=[[...Array(b.length+1).keys()]];for(let i=1;i<=a.length;i++){D[i]=[i];for(let j=1;j<=b.length;j++){D[i][j]=Math.min(D[i-1][j]+1,D[i][j-1]+1,D[i-1][j-1]+(a[i-1]===b[j-1]?0:1));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])D[i][j]=Math.min(D[i][j],D[i-2][j-2]+1)}}return D[a.length][b.length]}
const near=(a,b)=>a===b||dist(a,b)<=(Math.max(a.length,b.length)>=12?2:1),nearWord=(a,b)=>a===b||Math.min(a.length,b.length)>=5&&dist(a,b)<=1;
const VAGUE=/^(m|mr|mme|mlle|madame|monsieur|mademoiselle|locataire|colocataire|sarl|sas|sasu|eurl|snc|selarl|sci|societe|entreprise|association|famille|epoux|epouse|nee|veuve)$/,RUE=/^(rue|avenue|boulevard|place|chemin|impasse|allee|route|cours|square|quai|residence|batiment|etage|appartement|porte|escalier|lotissement|lieu|dit|des|les|aux|sur|bis|ter|quater|saint|sainte|general|marechal|docteur|president|colonel|capitaine|professeur)$/;
const ABR={r:'rue',av:'avenue',ave:'avenue',bd:'boulevard',bld:'boulevard',pl:'place',ch:'chemin',imp:'impasse',all:'allee',rte:'route',sq:'square',st:'saint',ste:'sainte',bat:'batiment',apt:'appartement',appt:'appartement',esc:'escalier'};
const adr=s=>norm(s).split(' ').map(w=>ABR[w]||w).join(' '),town=s=>adr(s).replace(/ (cedex|\d).*$/,'');              // ville sans arrondissement ni CEDEX
const words=s=>norm(s).split(' ').filter(w=>w&&!VAGUE.test(w)),nameOf=l=>words((l&&l.prenom||'')+' '+(l&&l.nom||'')).join(' '),namesOf=x=>(x.locs||[]).map(nameOf).filter(Boolean),nums=s=>norm(s).replace(/\D+/g,' ').trim();
const sorted=s=>s.split(' ').sort().join(' '),samePers=(a,b)=>near(a,b)||near(sorted(a),sorted(b)),
 // l'un des noms est contenu dans l'autre, initiales comprises (« Ba » et « Fatou Ba », « A. Ly » et « Anne Ly »)
 inside=(a,b)=>{const A=a.split(' '),B=b.split(' ');return A.some(w=>w.length>1&&B.includes(w))&&A.every(w=>B.some(v=>nearWord(v,w)||(v.length===1||w.length===1)&&v[0]===w[0]))},
 kin=(a,b)=>samePers(a,b)||inside(a,b)||inside(b,a)||a.split(' ').some(w=>w.length>=3&&!/^(dos|des|del|van|von|ben|bin)$/.test(w)&&b.split(' ').some(v=>nearWord(w,v)));
const sameCp=(a,b)=>!!norm(a.logcp)&&norm(a.logcp)===norm(b.logcp),sameTown=(a,b)=>{const x=town(a.logville),y=town(b.logville);return x&&y?near(x,y):!norm(a.logcp)||!norm(b.logcp)||sameCp(a,b)};
// même adresse : mêmes numéros et même texte à une faute près, ou précision ajoutée (étage, appartement)
const sameAdr=(l,d)=>{const a=adr(l.logadr),b=adr(d.logadr);return !a||sameTown(l,d)&&(nums(a)===nums(b)&&near(a,b)||(b+' ').startsWith(a+' '))};
const street=s=>adr(s).split(' ').filter(w=>/^\p{L}{3,}$/u.test(w)&&!RUE.test(w)),sameStreet=(l,d)=>{const a=street(l.logadr),b=street(d.logadr);return (sameTown(l,d)||sameCp(l,d))&&(a.length&&b.length?a.some(w=>b.some(v=>nearWord(w,v))):near(adr(l.logadr),adr(d.logadr)))};
const lockFrom=(x,locs)=>({logadr:x.logadr||'',logcp:x.logcp||'',logville:x.logville||'',locs:(locs||[]).filter(nameOf).map(l=>({id:l.id,civ:l.civ||'',prenom:l.prenom||'',nom:l.nom||''}))});
// Ce que le nouveau logement change aussi à l'écran (date, type, bailleur…), gardé tel que dans le dernier PDF pour l'ancien ; sans les mails
const CHAMPS=['phase','edlDate','edlHeure','pays','logtype','surface','annexes','meuble','bail','b_civ','b_prenom','b_nom','b_societe','b_adr','b_cp','b_ville','mand','m_nom','m_adr','m_pour'];
const docFrom=x=>({edlId:x.edlId,champs:Object.fromEntries(CHAMPS.map(k=>[k,x[k]===undefined?null:x[k]]))});
function docBack(d){const l=lockOf(srcOf(d)),o=l&&l.doc;if(!o||o.edlId!==d.edlId)return;const qui=()=>JSON.stringify([d.b_prenom,d.b_nom,d.b_societe]),man=()=>JSON.stringify([d.mand,d.m_nom]),q=qui(),m=man();
 for(const[k,v]of Object.entries(o.champs))if(v===null)delete d[k];else d[k]=JSON.parse(JSON.stringify(v));
 if(qui()!==q)delete d.b_mail;if(man()!==m)delete d.m_mail}                 // jamais le mail d'un autre
const archOf=id=>jarr('edl_entrees_v1').find(x=>x&&x.edlId===id);
// Entrée produite avant ce blocage, ou restaurée : l'archive des entrées en tient lieu
function lockOf(id){if(!H.lock[id]){const a=archOf(id);if(a){const x={...a,...a.parties,phase:'entree',pays:a.pays||'fr',edlDate:a.date,edlHeure:a.heure},o=docFrom(x);for(const k of CHAMPS)if(x[k]===undefined)delete o.champs[k];H.lock[id]={...lockFrom(a,x.locs),doc:o};saveHomes()}}return H.lock[id]||null}
function setLock(d){const id=srcOf(d),n=lockFrom(d,d.locs),k=lockOf(id),l=k&&!k.libre?k:null,noms=[...new Set([...(l?l.noms||namesOf(l):[]),...namesOf(n)])];
 if(l){if(!norm(n.logadr))Object.assign(n,{logadr:l.logadr,logcp:l.logcp,logville:l.logville});n.logcp=n.logcp||l.logcp;n.logville=n.logville||l.logville;if(!n.locs.length)n.locs=l.locs}H.lock[id]={...n,noms,doc:docFrom(d)}}
function sameHome(id,d){const l=lockOf(id);if(!l||l.libre||!Array.isArray(d.locs))return true;const L=l.noms||namesOf(l),N=namesOf(d);
 if(!L.length||!N.length)return sameAdr(l,d);return sameAdr(l,d)?N.some(n=>L.some(x=>kin(x,n))):sameStreet(l,d)&&N.every(n=>L.some(x=>samePers(x,n)))}
function putBack(d){const id=srcOf(d),l=lockOf(id),a=archOf(id),old=a&&a.parties&&a.parties.locs||[];if(norm(l.logadr))Object.assign(d,{logadr:l.logadr,logcp:l.logcp,logville:l.logville});
 // mail et téléphone : ceux affichés, sinon ceux de l'entrée archivée, et seulement s'il s'agit de la même personne
 if(l.locs.length)d.locs=l.locs.map(x=>{const de=L=>(L||[]).find(o=>o.id===x.id&&samePers(nameOf(o),nameOf(x)))||{},v=de(d.locs),y=de(old);return{...x,email:v.email||y.email||'',tel:v.tel||y.tel||''}})}
// Premier lancement avec ce blocage : un logement déjà en train de resservir se termine sans être bloqué
if(!H.lock){H.lock={};for(const k of ['attest_edl_v1',BEFORE]){const d=jget(k,null),id=d&&srcOf(d);if(!id||!isOpen(id))continue;if(!sameHome(id,d))H.lock[id]={libre:1};else if(H.done.includes(d.edlId)&&(!H.lock[id]||d.phase==='sortie'&&!H.lock[id].libre)){const o=k===BEFORE&&H.lock[id]&&H.lock[id].doc;setLock(d);if(o)H.lock[id].doc=o}}saveHomes()}
const curState=()=>{try{return window.__attest.edl.state().d}catch(_){return null}};
const untouched=id=>!H.done.includes(id)&&!archIds().has(id)&&!H.lock[id];
// « Oui, effacer » : tant que le PDF n'a pas été produit, on recommence le même logement ; à défaut, un logement ouvert laissé de côté
function keepId(d){const id=d&&d.edlId;if(id&&untouched(id)&&(H.opened.includes(id)||(H.legacy.includes(id)&&(d.phase!=='sortie'||!d.refId))))return{edlId:id,phDel:[]};
 while(H.spare.length){const s=H.spare.shift();saveHomes();if(!untouched(s.edlId))continue;
  const b=jget(BEFORE,null);if(b&&b.edlId===s.edlId)jset(BEFORE,{...b,edlId:newRev()});return s}return null}      // l'état mis de côté ne partage pas l'identifiant du nouveau logement
// L'utilisateur reprend une entrée alors que son état des lieux avait déjà ouvert (ou est en train de payer) un logement : ce logement reste à lui
function release(id,phDel){const it=jget(INTENT,null);if(!id||!untouched(id)||!(H.opened.includes(id)||(it&&it.source===id)||pendingList().some(p=>p.source===id)))return false;
 H.spare=H.spare.filter(s=>s.edlId!==id).concat({edlId:id,phDel:phDel||[]});saveHomes();return true}
// PDF produit : le logement gratuit est utilisé. Le compte est celui qui a pris ce logement, même s'il n'est plus connecté.
function produced(d){if(!d)return;setLock(d);markDone(d.edlId);const id=srcOf(d);for(const u of Object.keys(H.free))if(H.free[u]===id&&!H.unsent.some(x=>x.uid===u&&x.id===id))H.unsent.push({uid:u,id});saveHomes();ses().then(s=>s&&flushProduced(s)).catch(()=>{})}
async function flushProduced(s){for(const x of H.unsent.filter(x=>x.uid===s.user.id)){await api('/rest/v1/rpc/edl_free_home_produced',{method:'POST',body:JSON.stringify({p_source_edl_id:x.id})},s.access_token);H.unsent=H.unsent.filter(y=>y!==x);saveHomes()}}
async function activeEnt(s,lease){const e=await api('/rest/v1/edl_purchase_entitlements?'+qs({select:'id',owner_id:'eq.'+s.user.id,lease_id:'eq.'+lease,status:'eq.active',limit:'1'}),{},s.access_token);return e.length>0}

/* Pubs (spec §8.4) : pas de pub seulement pour un compte connecté avec au moins une sauvegarde active vérifiée par le serveur, revérifiée au moins une fois par semaine */
function noAds(){const n=jget(NOADS,null),u=uid();return !!(n&&u&&n.uid===u&&Date.now()-Number(n.t||0)<WEEK)}
// Relit les droits actifs : état « sans pub » et logements achetés. Réseau absent : on garde l'état connu (au plus 7 jours pour les pubs).
async function refreshAccount(){localStorage.removeItem(OLDADS);const s=await ses();if(!s){if(!ss())localStorage.removeItem(NOADS);return false}
 try{const e=await api('/rest/v1/edl_purchase_entitlements?'+qs({select:'lease_id',owner_id:'eq.'+s.user.id,status:'eq.active'}),{},s.access_token);
  if(!e.length){localStorage.removeItem(NOADS);clearMaps();return true}
  jset(NOADS,{uid:s.user.id,t:Date.now()});
  const ls=await api('/rest/v1/edl_leases?'+qs({select:'id,source_edl_id',id:'in.('+e.map(x=>x.lease_id).join(',')+')'}),{},s.access_token),keep=new Set();
  for(const l of ls)if(l.source_edl_id){setMap(l.source_edl_id,l.id);openHome(l.source_edl_id);keep.add(l.source_edl_id)}
  clearMaps(keep);return true}catch(_){return false}}

/* État local de la synchro, par état des lieux : h = empreinte, t = date de la dernière modification sur l'appareil, rev = version en ligne connue, synced */
const local=id=>(jget(LOCAL,{})||{})[id]||{};
function setLocal(id,o){const m=jget(LOCAL,{})||{};m[id]={...(m[id]||{}),...o};jset(LOCAL,m)}
const archived=()=>jget(ARCH,{})||{};
function markArchived(id,fp){const m=archived();m[id]=fp||'1';jset(ARCH,m)}

/* Interface */
function home(){try{const d=window.__attest.edl.state().d;if(!d||!d.edlId)return null;return{edlId:d.edlId,phase:d.phase||'entree',source:srcOf(d),label:[d.logadr,d.logcp,d.logville].map(x=>String(x||'').trim()).filter(Boolean).join(', ')||'Logement'}}catch(_){return null}}
function enc(p){return p.split('/').map(encodeURIComponent).join('/')}
function ensure(){if(panel)return;const b=document.createElement('button');b.type='button';b.textContent='Compte / Mes logements';b.style.cssText='display:block;margin:0 auto 10px;background:#fff;color:#111;border:1px solid #fff;border-radius:999px;padding:8px 14px;min-height:42px;font:600 14px system-ui';const h=document.querySelector('header'),m=document.querySelector('.vmenu .act');if(m){b.style.cssText='';m.append(b)}else if(h)h.insertBefore(b,document.getElementById('title'));panel=document.createElement('div');panel.id='edl-cloud-panel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','edl-cloud-title');panel.style.cssText='position:fixed;inset:0;z-index:2147482500;background:#0009;overflow:auto;padding:16px;box-sizing:border-box';panel.innerHTML='<style>#edl-cloud-panel{--c-card:#fff;--c-ink:#0d0d0d;--c-mute:#595957;--c-line:#e8e8e4;--c-field:#767676;--c-acc:#0f7d4b;--c-on:#fff;--c-warn:#fff4dc;--c-err:#a31621}@media (prefers-color-scheme:dark){#edl-cloud-panel{--c-card:#1f1f1e;--c-ink:#f2f2ee;--c-mute:#b3b3ad;--c-line:#3a3a35;--c-field:#8a8a84;--c-acc:#5ccb95;--c-on:#0d0d0d;--c-warn:#3a2f14;--c-err:#ffb38a}}#edl-cloud-panel section{color-scheme:light dark}#edl-cloud-panel a{color:var(--c-ink);text-decoration-color:var(--c-acc);text-decoration-thickness:2px;text-underline-offset:2px}#edl-cloud-panel button{font:600 15px system-ui;min-height:44px;padding:10px 16px;margin:4px 6px 4px 0;border-radius:12px;background:transparent;color:var(--c-ink);border:2px solid var(--c-field);cursor:pointer}#edl-cloud-panel button:focus-visible{outline:3px solid var(--c-ink);outline-offset:2px}#edl-cloud-panel [data-buy],#edl-cloud-panel [data-free],#edl-cloud-panel [data-play],#edl-cloud-panel [data-suite],#edl-cloud-panel [data-remettre],#edl-cloud-panel form button{display:block;width:100%;min-height:54px;margin:8px 0;background:var(--c-acc);border-color:var(--c-acc);color:var(--c-on);font:800 17px system-ui}#edl-cloud-panel form.edl-secondaire button{display:inline-block;width:auto;min-height:44px;background:transparent;border-color:var(--c-field);color:var(--c-ink);font:600 15px system-ui}#edl-cloud-panel .edl-option{border:1px solid var(--c-line);border-radius:12px;padding:4px 14px 10px;margin:18px 0}#edl-cloud-panel .edl-option [data-buy]{min-height:44px;background:transparent;border-color:var(--c-field);color:var(--c-ink);font:600 15px system-ui}#edl-cloud-panel [data-buy]:disabled{background:transparent;color:var(--c-mute);border-color:var(--c-line);cursor:not-allowed}#edl-cloud-panel [data-delete]{color:var(--c-err);border-color:var(--c-err)}</style><section style="max-width:580px;margin:6vh auto;background:var(--c-card);color:var(--c-ink);border-radius:20px;padding:20px;font:15px/1.5 system-ui"><button type="button" data-close style="float:right;padding:8px 14px">Fermer</button><h2 id="edl-cloud-title" tabindex="-1" style="outline:none">Mon compte</h2><div id="edl-cloud-body"></div></section>';document.body.appendChild(panel);b.onclick=open;panel.addEventListener('submit',submit);
 panel.addEventListener('click',e=>{const t=e.target,c=s=>t.closest(s);if(t===panel||c('[data-close]'))closePanel();else if(c('[data-free]'))claimFree();else if(c('[data-pick]')){closePanel();const n=document.querySelector('[data-reprise]');if(n)n.scrollIntoView({block:'center'})}else if(c('[data-remettre]')){putBack(curState());finishGate()}else if(c('[data-nouveau]'))newHome();else if(c('[data-homes]'))open();else if(c('[data-other]')){const d=curState();if(d)notExit.add(d.edlId);render()}else if(c('[data-mail]')){setEmail('');render()}else if(c('[data-play]'))openTab(PLAY_URL,'_blank','noopener');else if(c('[data-buy]'))buy();else if(c('[data-retry]'))retryClick();else if(c('[data-refresh]'))render();else if(c('[data-out]'))logout();else if(c('[data-delete]'))deleteAccount();else if(c('[data-refused-ok]')){localStorage.removeItem(REFUSED+'_msg');localStorage.removeItem(REFUSED+'_auto');render()}else if(c('[data-pdf]'))download(c('[data-pdf]').dataset.pdf);else if(c('[data-restore]'))restoreDoc(c('[data-restore]').dataset.restore);else if(c('[data-undo]'))undoRestore()})}
// lecteur d'écran et clavier : le focus entre dans l'écran, puis revient où il était
let before=null;
function showPanel(){if(panel.hidden)before=document.activeElement;panel.hidden=false;$('#edl-cloud-title').focus()}
const keepFocus=()=>{if(!panel.hidden&&!panel.contains(document.activeElement))$('#edl-cloud-title').focus()};
function closePanel(){gateOn=false;panel.hidden=true;if(before&&before.isConnected)before.focus({preventScroll:true});before=null}
async function open(){ensure();gateOn=false;showPanel();await render();keepFocus()}
// Messages du service de connexion, renvoyés en anglais par Supabase
const loginError=x=>x.status===429?'Trop de demandes de code. Patientez quelques minutes, puis réessayez.':x.status===400||x.status===401||x.status===403?(email&&email===EXAM?'Mot de passe incorrect.':'Code incorrect ou expiré. Vérifiez-le, ou demandez-en un nouveau.'):!x.status?'Connexion internet nécessaire. Réessayez quand le réseau est revenu.':x.message;
// Message d'erreur dans l'écran ouvert : le clavier peut le cacher, on le referme, puis on amène le message à l'écran
function alerte(s){const n=$('#edl-status');if(!n)return;n.textContent=W(s);n.style.cssText='color:var(--c-err);font-weight:600';if(document.activeElement)document.activeElement.blur();n.scrollIntoView({block:'center'})}
async function submit(e){if(!e.target.matches('#edl-login,#edl-code-form'))return;e.preventDefault();if(busy)return;busy=true;try{
 if(e.target.id==='edl-login'){const m=$('#edl-email').value.trim().toLowerCase();
  if(EXAM&&m===EXAM){setEmail(m);await render();return}                       // compte d'examen de Google : mot de passe, car l'examinateur ne reçoit pas nos e-mails
  await api('/auth/v1/otp',{method:'POST',body:JSON.stringify({email:m,create_user:true})});setEmail(m);await render();$('#edl-status').textContent='Code envoyé par e-mail à '+m+'.';$('#edl-code').focus()}
 else{const v=$('#edl-code').value;saveSes(EXAM&&email===EXAM?await api('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password:v})}):await api('/auth/v1/verify',{method:'POST',body:JSON.stringify({email,token:v.trim(),type:'email'})}));setEmail('');await refreshAccount();await recoverPurchases();await render()}}
 catch(x){alerte(loginError(x))}finally{busy=false}}
async function logout(){const s=await ses();if(s)try{await api('/auth/v1/logout?scope=local',{method:'POST'},s.access_token)}catch(_){}clearSession();render()}

const privacyLink='<a href="'+PRIVACY_URL+'" target="_blank" rel="noopener">Politique de confidentialité</a>';
function loginHtml(){const st=' style="display:block;width:100%;box-sizing:border-box;padding:12px;margin:6px 0 12px;font:16px system-ui"',exam=EXAM&&email===EXAM;
 return (exam?'':'<form id="edl-login"'+(email?' class="edl-secondaire"':'')+'><label for="edl-email">Adresse e-mail</label><input id="edl-email" type="email" autocomplete="email" required'+st+' value="'+esc(email)+'"><button>'+(email?'Renvoyer un code':'Recevoir mon code')+'</button></form>')
 +(email?'<form id="edl-code-form"><label for="edl-code">'+(exam?'Mot de passe':'Code reçu par e-mail')+'</label><input id="edl-code" '+(exam?'type="password" autocomplete="current-password"':'type="text" inputmode="numeric" autocomplete="one-time-code"')+' required'+st+'><button>'+(exam?'Se connecter':'Vérifier le code')+'</button></form>'+(exam?'<p><button type="button" data-mail>Changer d’adresse</button></p>':''):'')
 +'<p id="edl-status" role="status"></p><p style="color:var(--c-mute);font-size:14px">Votre adresse sert à votre compte et à compter votre logement gratuit. Durées de conservation et droits : '+privacyLink+'.</p>'}
async function playPrice(){if(np)try{const r=await np.getProducts({productIdentifiers:[pid],productType:'inapp'});if(r.products&&r.products[0])return r.products[0].priceString||''}catch(_){}return ''}
// Achats connus de Google Play pour ce compte : waiting = paiement en attente chez Google ; paid = payé, pas encore terminé chez nous
async function playState(s){const o={waiting:false,paid:false};if(!np||typeof np.getPurchases!=='function')return o;try{const r=await np.getPurchases({productType:'inapp'}),refused=new Set(refusedList());
 for(const t of (r&&r.purchases)||[]){if(t.productIdentifier!==pid||!t.purchaseToken||refused.has(t.purchaseToken)||(t.appAccountToken&&t.appAccountToken!==s.user.id))continue;if(t.purchaseState&&String(t.purchaseState)!=='1')o.waiting=true;else o.paid=true}}catch(_){}return o}
const WAIT_HTML='<p style="border:1px solid var(--c-field);background:var(--c-warn);border-radius:10px;padding:10px"><b>Paiement en attente chez Google Play : ne rachetez pas.</b> Le logement s’ouvrira tout seul dès que Google aura confirmé le paiement.</p><p><button type="button" data-refresh>Vérifier maintenant</button></p>';
const PAID_HTML='<p>Achat Google Play payé, validation en attente. Elle sera reprise automatiquement ; vous n’avez pas à racheter.</p><button type="button" data-retry>Réessayer la validation maintenant</button>';
// Prix relevés sur Google Play le 25/12/2026, selon le pays choisi pour le logement ; Google Play a le dernier mot (pays du compte Google)
const webPrix=()=>{const p=String((curState()||{}).pays||'');return p.startsWith('ch-')?'5,40 CHF':p==='qc'?'8,99 $':'6,99 €'};
const webBuy=()=>'<p>Vous avez utilisé votre logement gratuit. Un nouveau logement coûte <b>'+webPrix()+'</b>, entrée et sortie comprises, avec la sauvegarde en ligne.</p><p>L’achat se fait dans l’appli Android, avec le même compte. Google Play affiche le prix exact de votre pays avant de payer. Commencez-y le logement : vous pourrez ensuite le retrouver ici, dans « Compte / Mes logements ».</p>'+(/Android/i.test(navigator.userAgent)?'':'<p>Ouvrez ce lien sur votre téléphone Android. L’achat n’est pas encore possible sur iPhone ou sur ordinateur.</p>')+'<p><button type="button" data-play>Ouvrir l’appli sur Google Play</button></p>';
const NET_HTML='<p>Il faut une connexion internet pour commencer un nouveau logement. Vos réponses sont gardées. Un état des lieux déjà commencé fonctionne sans réseau.</p><p><button type="button" data-refresh>Réessayer</button></p>';

/* Écran affiché avant l'étape 3 quand le logement n'est pas ouvert */
const notExit=new Set();                                                      // sorties déclarées « un autre logement » (cette session)
function gate(){ensure();gateOn=true;showPanel();return render()}
function finishGate(){closePanel();const m=$('#edl-cloud-notice');if(m&&/^L’adresse ou le locataire a changé/.test(m.textContent))m.remove();try{window.__attest.edl.resume()}catch(_){}queueCurrentDraft()}
async function renderGate(){const n=++gateSeq,b=$('#edl-cloud-body'),d=curState(),put=(titre,html)=>{if(gateOn&&n===gateSeq){$('#edl-cloud-title').textContent=titre;b.innerHTML=W(html);keepFocus()}};
 if(!d)return;if(canOpen(d))return finishGate();const id=srcOf(d);
 if(isOpen(id)){const l=lockOf(id),qui=l.locs.map(x=>[x.prenom,x.nom].filter(Boolean).join(' ')).join(', ');
  return put('Autre logement ?','<p>Un PDF a déjà été fait pour ce logement :</p><p><b>'+esc(labOf(l))+'</b>'+(qui?'<br>Locataire : <b>'+esc(qui)+'</b>':'')+'</p><p>L’adresse ou le locataire a changé. Un logement, gratuit ou acheté, vaut pour une adresse et un locataire, de l’entrée à la sortie. Un nouveau locataire compte comme un nouveau logement.</p><p><button type="button" data-remettre>Remettre l’adresse et le locataire</button><button type="button" data-nouveau>C’est un nouveau logement</button></p><p id="edl-status" role="status"></p><p style="color:var(--c-mute);font-size:14px">Pour un nouveau logement, l’adresse, le bailleur et le locataire que vous venez de saisir sont gardés. Le reste repart à zéro.</p>')}
 if(d.phase==='sortie'&&!d.refId&&!notExit.has(d.edlId)&&jarr('edl_entrees_v1').some(a=>a&&a.edlId!==d.edlId))
  return put('Quel logement ?','<p>Est-ce la sortie d’un logement déjà enregistré sur ce téléphone ? Dans ce cas, elle est comprise : il n’y a rien à payer.</p><p><button type="button" data-pick>Oui, le choisir</button> <button type="button" data-other>Non, un autre logement</button></p>');
 const stored=ss(),NET='Pas de connexion';
 if(!stored)return navigator.onLine===false?put(NET,NET_HTML):put('Votre premier logement est gratuit','<p>Pour commencer, créez votre compte avec votre adresse e-mail. Vous recevez un code, sans mot de passe à retenir.</p>'+loginHtml());
 put('Votre logement','<p>Un instant…</p>');
 const s=await ses();if(!s)return ss()?put(NET,NET_HTML):renderGate();
 try{await refreshAccount();let play=await playState(s);if(play.paid||pendingList().some(p=>!p.leaseId&&(!p.uid||p.uid===s.user.id))){await recoverPurchases();play=await playState(s)}
  if(canOpen(d))return gateOn&&n===gateSeq?finishGate():undefined;
  // nouveau téléphone ou réinstallation : le logement acheté est en ligne, il ne doit pas être racheté
  const suite=noAds()?'<p style="clear:both;border:1px solid var(--c-field);background:var(--c-warn);border-radius:10px;padding:10px"><b>C’est la suite d’un logement déjà acheté ?</b> Restaurez-le d’abord : il n’y a rien à repayer.</p><p><button type="button" data-homes>Voir mes logements</button></p>':'';
  const who='<p style="color:var(--c-mute);font-size:14px">Connecté avec '+esc(s.user.email)+'</p><p id="edl-status" role="status"></p>';
  if(pendingList().some(p=>p.source===id&&(!p.uid||p.uid===s.user.id)))return put('Achat en cours de validation',PAID_HTML+who);
  await flushProduced(s);
  const f=(await api('/rest/v1/edl_free_homes?'+qs({select:'source_edl_id,produced_at',owner_id:'eq.'+s.user.id}),{},s.access_token))[0],exam=String(s.user.app_metadata&&s.user.app_metadata.edl_examen)==='true';
  if(!f||!f.produced_at||f.source_edl_id===id||exam)return put('Votre logement gratuit',suite+'<p>Ce logement est votre logement gratuit : entrée et sortie comprises. Il reste sur ce téléphone et n’est pas sauvegardé en ligne.</p><p>Gardez vos PDF : si vous '+(WEB?'changez d’appareil ou de navigateur, ou si les données de ce site sont effacées (Safari peut le faire de lui-même après plusieurs jours sans visite)':'changez de téléphone ou désinstallez l’appli')+' avant la sortie, l’entrée ne pourra pas être reprise et la sortie comptera comme un nouveau logement, payant.</p>'+(WEB?'<p>Le logement gratuit est le même sur le site et dans l’appli Android : un seul par compte.</p>':'')+'<p><button type="button" data-free>Commencer</button></p>'+who);
  if(play.waiting)return put('Paiement en attente',WAIT_HTML+who);
  if(WEB)return put('Nouveau logement',suite+webBuy()+who);
  const price=await playPrice();
  put('Nouveau logement',suite+'<p>Vous avez utilisé votre logement gratuit. Ce nouveau logement coûte <b>'+esc(price||'le prix affiché par Google Play')+'</b> :</p><ul><li>entrée et sortie comprises ;</li><li>données, photos, signatures et PDF sauvegardés en ligne, à retrouver sur un autre téléphone ;</li><li>plus de publicité dans l’appli tant que la sauvegarde est active.</li></ul><p>Achat ponctuel par Google Play, sans abonnement.</p><p><button type="button" data-buy>Acheter'+(price?' — '+esc(price):'')+'</button></p>'+who)}
 catch(x){put(x.status?'Service indisponible':NET,x.status?'<p>Le service de compte ne répond pas correctement. Vos réponses sont gardées : réessayez dans quelques minutes.</p><p><button type="button" data-refresh>Réessayer</button></p>':NET_HTML)}}
// Nouveau logement commencé sur l'ancien : nouvel identifiant (ou logement déjà ouvert mis de côté), parties gardées ; l'ancien est rendu à son adresse, puis gardé par restore()
// Recopie de photos en une fois : toutes ou aucune ; dit aussi l'abandon quand le téléphone est plein
const PHDB=f=>new Promise((ok,ko)=>{const r=indexedDB.open('attestations',1);r.onupgradeneeded=()=>r.result.createObjectStore('files',{keyPath:'id'});r.onerror=()=>ko(r.error);
 r.onsuccess=()=>{const x=r.result,fin=(g,v)=>{x.close();g(v)};let t;try{t=x.transaction('files','readwrite');t.oncomplete=()=>fin(ok);t.onabort=()=>fin(ko,t.error||Error('photos'));f(t.objectStore('files'))}catch(z){try{t.abort()}catch(_){}fin(ko,z)}}});
async function newHome(){if(busy)return;const d=curState(),avant=localStorage.getItem('attest_edl_v1'),old=localStorage.getItem(BEFORE),b=jget(BEFORE,null),autre=b&&b.edlId&&b.edlId!==d.edlId;
 if(!confirm(W('Commencer un nouveau logement ?\n\nL’adresse, le bailleur et le locataire saisis sont gardés. L’état des lieux ouvert maintenant est mis de côté sur ce téléphone : vous pourrez y revenir dans « Compte / Mes logements ».'+(autre?'\n\nIl prendra la place de l’état des lieux '+phaseLab(b.phase)+' « '+labOf(b)+' », qui ne pourra plus être repris.':''))))return;
 busy=true;try{const e=window.__attest.edl,saisi=JSON.parse(JSON.stringify(d)),st={phase:d.phase,_step:1};
  for(const k of ['pays','_paysChoisi','logadr','logcp','logville','logtype','surface','annexes','meuble','bail','b_civ','b_prenom','b_nom','b_societe','b_adr','b_cp','b_ville','b_mail','mand','m_nom','m_adr','m_mail','m_pour','locs'])if(saisi[k]!==undefined)st[k]=saisi[k];
  // une sortie qui avait elle-même ouvert un logement : ce logement sert au nouveau, l'ancien prend un autre identifiant et garde ses photos
  const sien=d.edlId!==srcOf(d)&&H.opened.includes(d.edlId)&&untouched(d.edlId)?d.edlId:'',ph=sien?e.photos().filter(p=>p.edl===sien):[];
  // plus de place : tout revient comme avant le toucher, logement ouvert compris
  const annule=()=>{for(const k of Object.keys(d))delete d[k];Object.assign(d,saisi);try{if(avant!==null)localStorage.setItem('attest_edl_v1',avant);if(old===null)localStorage.removeItem(BEFORE);else localStorage.setItem(BEFORE,old)}catch(_){}
   alerte('Mémoire pleine : l’état des lieux ouvert ne peut pas être mis de côté. Supprimez des photos ou d’anciens états des lieux, puis réessayez.')};
  docBack(d);putBack(d);if(sien)d.edlId=newRev();const s=JSON.stringify(d),copies=ph.map(p=>({...p,id:newRev(),edl:d.edlId}));
  if(copies.length)try{await PHDB(f=>copies.forEach(p=>f.put(p)))}catch(_){return annule()}
  try{localStorage.setItem(BEFORE,s);localStorage.setItem('attest_edl_v1',s)}catch(_){if(copies.length)await PHDB(f=>copies.forEach(p=>f.delete(p.id))).catch(()=>{});return annule()}
  // après la copie : la réserve payée n'est prise que si tout est gardé
  const g=sien?{edlId:sien,phDel:[...(saisi._phDel||[]),...ph.map(p=>p.id)]}:keepId(d);st.edlId=g?g.edlId:newRev();if(g&&g.phDel.length)st._phDel=g.phDel;
  queueDraft(d,[...e.photos().filter(p=>!ph.includes(p)),...copies]);try{await e.restore(st,[],{dropLocal:!!ph.length})}catch(_){if(ph.length)await PHDB(f=>ph.forEach(p=>f.delete(p.id))).catch(()=>{});if(g){H.spare.unshift(g);saveHomes()}alerte('Le nouveau logement n’a pas pu être ouvert. Rien n’est perdu : fermez l’appli, rouvrez-la, puis réessayez.');return}}finally{busy=false}await gate()}
// Le logement gratuit n'est pris qu'ici, au toucher de « Commencer »
async function claimFree(){if(busy)return;busy=true;try{const d=curState(),id=srcOf(d),s=await ses();if(!s)throw Error();
  await flushProduced(s);const r=await api('/rest/v1/rpc/edl_claim_free_home',{method:'POST',body:JSON.stringify({p_source_edl_id:id})},s.access_token);
  if(r==='granted'||r==='already'){H.free[s.user.id]=id;openHome(id);saveHomes();finishGate()}else await render()}
 catch(x){const n=$('#edl-status');if(n)n.textContent=x.status?'Le service de compte ne répond pas correctement. Réessayez dans quelques minutes.':'Il faut une connexion internet pour commencer un nouveau logement. Vos réponses sont gardées.'}finally{busy=false}}

async function render(){ensure();if(gateOn)return renderGate();$('#edl-cloud-title').textContent='Mon compte';const b=$('#edl-cloud-body'),stored=ss();
 if(!stored){b.innerHTML='<p>Votre premier logement est gratuit, entrée et sortie comprises. Le compte sert à le compter, puis à '+(WEB?'retrouver les logements achetés dans l’appli Android':'acheter et à retrouver les logements suivants')+'. Vous recevez un code par e-mail, sans mot de passe à retenir.</p>'+loginHtml()+W(undoHtml());return}
 const s=await ses();
 const foot=undoHtml()+'<p><button type="button" data-refresh>Actualiser</button> <button type="button" data-out>Se déconnecter</button></p><p><button type="button" data-delete style="color:var(--c-err)">Supprimer mon compte</button> <a href="'+DELETE_URL+'" target="_blank" rel="noopener">ou depuis le site vitfix.fr</a></p><p>'+privacyLink+'</p><p id="edl-status" role="status"></p>';
 if(!s){b.innerHTML=W('<p>Connecté avec <b>'+esc(stored.user&&stored.user.email)+'</b>.</p><p>Hors connexion : vos états des lieux restent sur ce téléphone. La sauvegarde reprendra au retour du réseau.</p>'+foot);return}
 await refreshAccount();
 const h=home(),lease=h?map(h.source):'',pend=pendingList().filter(p=>!p.uid||p.uid===s.user.id),refusedMsg=localStorage.getItem(REFUSED+'_msg');
 let top='';
 if(refusedMsg)top+='<div style="border:1px solid var(--c-field);background:var(--c-warn);border-radius:10px;padding:10px;margin:10px 0"><p>Un achat Google Play n’a pas pu être rattaché à ce compte : '+esc(refusedMsg)+'</p>'+(localStorage.getItem(REFUSED+'_auto')==='1'?'<p>Cet achat n’a pas été validé : Google Play le rembourse automatiquement sous 3 jours.</p>':'')+'<p>Pour toute question sur cet achat, écrivez à '+CONTACT+' en indiquant le numéro de commande Google Play.</p><button type="button" data-refused-ok>J’ai compris</button></div>';
 if(pend.length)top+=PAID_HTML;
 // La gratuité d'abord ; l'achat ensuite, en option, seulement pour un logement déjà ouvert que l'on veut sauvegarder. Les autres passent par l'étape 3
 const GO='<p><button type="button" data-suite data-close>Continuer mon état des lieux</button></p>',isFree=h&&(H.legacy.includes(h.source)||Object.values(H.free).includes(h.source));
 let buyHtml='';
 if(h&&lease)buyHtml='<p>Ce logement est sauvegardé en ligne.</p>';
 else if(h&&canOpen(curState())&&!pend.some(p=>p.source===h.source)){if((await playState(s)).waiting)buyHtml=WAIT_HTML;else{const price=await playPrice();
  buyHtml=(isFree?'<h3>Ce logement est gratuit</h3><p>Entrée et sortie comprises : vous n’avez rien à acheter.</p>':'<h3>Ce logement est ouvert</h3><p>Entrée et sortie comprises : vous n’avez rien à payer pour le continuer.</p>')+GO
   +(WEB?'':'<div class="edl-option"><h3>Facultatif : la sauvegarde en ligne</h3><p>Sans elle, '+(h.label==='Logement'?'ce logement':'« '+esc(h.label)+' »')+' n’est pas sauvegardé en ligne sur votre compte. Avec elle, vous retrouvez vos états des lieux, photos, signatures et PDF sur un autre téléphone, et l’appli n’affiche plus de publicité tant que la sauvegarde est active.</p>'+((curState()||{}).phase==='sortie'?'<p>Seul l’état des lieux ouvert est envoyé : gardez le PDF signé de l’entrée.</p>':'')+'<p>Achat ponctuel par Google Play, sans abonnement.</p><p><button type="button" data-buy>Sauvegarder en ligne'+(price?' — '+esc(price):'')+'</button></p></div>')}}
 else if(h&&!pend.length)try{await flushProduced(s);const f=(await api('/rest/v1/edl_free_homes?'+qs({select:'produced_at',owner_id:'eq.'+s.user.id}),{},s.access_token))[0];
  if(!f||!f.produced_at)buyHtml='<h3>Votre premier logement est gratuit</h3><p>Entrée et sortie comprises : vous n’avez rien à acheter pour commencer.</p>'+GO;else if(WEB)buyHtml=webBuy()}catch(_){}
 if(gateOn)return;
 b.innerHTML=W('<p>Connecté avec <b>'+esc(s.user.email)+'</b></p>'+top+buyHtml+'<div id="edl-cloud-docs">Chargement…</div>'+foot);
 await list(s)}

/* Mes logements : compare chaque brouillon en ligne avec ce téléphone, sans rien envoyer.
   Un logement remboursé reste listé 30 jours en lecture seule (PDF, restauration), comme le permet le serveur (spec §8.5) ; la synchro reste réservée aux droits actifs. */
async function list(s){const n=$('#edl-cloud-docs');if(!n)return;s=s||await ses();if(!s)return;try{
 const lim=Date.now()-30*864e5,e=(await api('/rest/v1/edl_purchase_entitlements?'+qs({select:'lease_id,status,revoked_at',owner_id:'eq.'+s.user.id}),{},s.access_token)).filter(x=>x.status==='active'||(x.status==='refunded'&&Date.parse(x.revoked_at)>lim));
 const act=new Set(e.filter(x=>x.status==='active').map(x=>x.lease_id)),until={};for(const x of e)if(!act.has(x.lease_id))until[x.lease_id]=Date.parse(x.revoked_at)+30*864e5;
 if(!e.length){n.innerHTML='<h3>Mes logements</h3><p>Aucun logement sauvegardé.</p>';return}
 const ls=await api('/rest/v1/edl_leases?'+qs({select:'id,property_label',id:'in.('+e.map(x=>x.lease_id).join(',')+')',order:'created_at.desc'}),{},s.access_token);
 const ds=await api('/rest/v1/edl_documents?'+qs({select:'id,phase,created_at,signed_at,pdf_object_path,lease_id,source_edl_id,updated_at:payload->>updated_at,rev:payload->>rev',lease_id:'in.('+ls.map(x=>x.id).join(',')+')',order:'created_at.desc'}),{},s.access_token);
 const cur=home();
 n.innerHTML='<h3>Mes logements</h3>'+ls.map(l=>'<div style="border-top:1px solid var(--c-line);padding:12px 0"><b>'+esc(l.property_label)+'</b>'+(until[l.id]?'<p><i>Achat remboursé : consultation seule, disponible jusqu’au '+esc(new Date(until[l.id]).toLocaleDateString('fr-FR'))+'.</i></p>':'')+ds.filter(d=>d.lease_id===l.id).map(d=>{
  const t=Date.parse(d.updated_at)||0,loc=local(d.source_edl_id);let note='';
  if(!d.signed_at&&cur&&cur.edlId===d.source_edl_id){if(d.rev&&d.rev!==loc.rev&&t>Number(loc.t||0))note=W(' <i>Version en ligne plus récente que ce téléphone.</i>');else if(loc.synced===false)note=W(' <i>Modifications de ce téléphone pas encore envoyées.</i>')}
  return '<p>État des lieux '+(d.phase==='entree'?'d’entrée':'de sortie')+' · '+(d.signed_at?'signé le '+esc(fmt(d.signed_at)):'brouillon'+(t?' du '+esc(fmt(t)):''))+note+' '+(d.pdf_object_path?'<button type="button" data-pdf="'+esc(d.pdf_object_path)+'">Ouvrir le PDF</button> ':'')+'<button type="button" data-restore="'+esc(d.id)+'">'+W('Restaurer sur ce téléphone')+'</button></p>'}).join('')+'</div>').join('')
}catch(x){n.textContent=x.message||'Logements indisponibles.'}}

/* Achats Google Play */
function pendingList(){const a=jget(PEND,[]);return Array.isArray(a)?a:[]}
function setPending(a){if(a.length)jset(PEND,a);else localStorage.removeItem(PEND)}
function addPending(p){const a=pendingList().filter(x=>x.purchaseToken!==p.purchaseToken);a.push(p);setPending(a)}
function refusedList(){const a=jget(REFUSED,[]);return Array.isArray(a)?a:[]}
function migrateOld(){const o=jget(OLDPEND,null);if(o&&o.purchaseToken)addPending({purchaseToken:o.purchaseToken,source:o.source,label:o.label,uid:''});localStorage.removeItem(OLDPEND)}
async function buy(){if(busy)return;busy=true;try{const s=await ses(),h=home();if(!s||!h)throw Error('Connectez-vous et ouvrez le logement.');if(!np)throw Error('Google Play Billing indisponible.');
 // achat déjà lancé chez Google : on le reprend, on ne rachète jamais
 let play=await playState(s);if(play.paid){await recoverPurchases();play=await playState(s);if(map(h.source)){if(gateOn)finishGate();else await render();return}}
 if(play.waiting||play.paid||pendingList().some(p=>p.source===h.source)){msg('Un achat Google Play est déjà en cours de validation : ne rachetez pas.');await render();return}
 const x=await np.getProducts({productIdentifiers:[pid],productType:'inapp'}),p=x.products&&x.products[0];if(!p)throw Error('Produit indisponible dans Google Play.');const lieu=h.label==='Logement'?'ce logement':'le logement « '+h.label+' »',prix=p.priceString||'Google Play';if(!confirm(canOpen(curState())?'Sauvegarder '+lieu+' en ligne'+(p.priceString?' pour '+prix:'')+' ?\n\nC’est facultatif : ce logement reste utilisable sans cet achat.':'Acheter '+lieu+' au prix de '+prix+' ?\n\nEntrée et sortie comprises, avec la sauvegarde en ligne.'))return;
 // le logement visé est noté avant le paiement : un achat repris au démarrage suivant (appli fermée, paiement en attente) retrouve ainsi son logement
 jset(INTENT,{source:h.source,label:h.label,uid:s.user.id,t:Date.now()});
 let tx;try{tx=await np.purchaseProduct({productIdentifier:pid,productType:'inapp',quantity:1,isConsumable:true,autoAcknowledgePurchases:false,appAccountToken:s.user.id})}
 catch(err){if(/pending/i.test(String(err&&err.message||err)))msg('Paiement en attente chez Google Play : ne rachetez pas. Le logement s’ouvrira dès que Google aura confirmé le paiement.');else msg('Achat non terminé. Si Google Play a débité le paiement, la validation reprendra au prochain démarrage de l’appli : ne rachetez pas.');await render();return}
 if(!tx||!tx.purchaseToken)throw Error('Jeton d’achat absent : ne rachetez pas, la validation sera reprise au prochain démarrage de l’appli.');
 addPending({purchaseToken:tx.purchaseToken,source:h.source,label:h.label,uid:s.user.id});
 await processPending();if(pendingList().some(p=>p.purchaseToken===tx.purchaseToken&&!p.leaseId))await processPending(); // un passage déjà en cours a pu manquer ce jeton
 if(gateOn&&canOpen(curState()))finishGate();else{queueCurrentDraft();await render()}}catch(x){msg(x.message||'Achat non confirmé. Réessayez sans racheter.')}finally{busy=false}}
// Envoie à verifier-achat les achats payés non validés. Jeton gardé si la consommation reste à faire, si le réseau manque ou si Google n'a pas pu répondre.
// Refus définitif seulement : 409 (achat déjà utilisé ou rattaché ailleurs), 403 « autre compte », 402 « remboursé ou annulé ».
// Un 402 « Google Play n'a pas confirmé » peut venir d'une panne passagère de Google (5xx, quota) : le jeton est gardé et retenté.
const definitive=x=>x.status===409||(x.status===403&&/autre compte/i.test(x.message||''))||(x.status===402&&/rembours|annul/i.test(x.message||''));
let processing=null;
function processPending(){if(!processing)processing=(async()=>{try{const s=await ses();if(!s)return;let ok=0;
 for(const p of pendingList().filter(p=>!p.uid||p.uid===s.user.id)){
  try{const r=await api('/functions/v1/verifier-achat',{method:'POST',body:JSON.stringify({purchaseToken:p.purchaseToken,productId:pid,sourceEdlId:p.source,propertyLabel:p.label})},s.access_token);
   if(!r.leaseId)continue;
   if(!p.recovered){setMap(p.source,r.leaseId);openHome(p.source)}             // achat retrouvé : c'est le serveur qui dit quel logement il ouvre (refreshAccount)
   const it=jget(INTENT,null);if(it&&it.source===p.source)localStorage.removeItem(INTENT);
   if(r.consumptionPending)setPending(pendingList().map(x=>x.purchaseToken===p.purchaseToken?{...x,uid:s.user.id,leaseId:r.leaseId}:x));
   else setPending(pendingList().filter(x=>x.purchaseToken!==p.purchaseToken));
   ok++}
  catch(x){if(definitive(x)){setPending(pendingList().filter(y=>y.purchaseToken!==p.purchaseToken));const rf=refusedList();rf.push(p.purchaseToken);jset(REFUSED,rf.slice(-20));localStorage.setItem(REFUSED+'_msg',x.message||'achat refusé par le serveur.');if(x.body&&x.body.autoRefund===true)localStorage.setItem(REFUSED+'_auto','1');else localStorage.removeItem(REFUSED+'_auto');msg('Achat non rattaché : '+(x.message||'refus du serveur')+'. Ouvrez « Mon compte » pour la suite.')}}}
 if(ok){await refreshAccount();msg('Achat Google Play vérifié : logement sauvegardé en ligne.')}}finally{processing=null}})();return processing}
// Au démarrage et au retour dans l'appli : achats Play payés mais non consommés (appli fermée avant la validation, paiement en attente devenu valide, consommation échouée)
async function recoverPurchases(){migrateOld();try{const s=await ses();if(!s)return;
 if(np&&typeof np.getPurchases==='function'){const r=await np.getPurchases({productType:'inapp'}),refused=new Set(refusedList()),known=new Set(pendingList().map(p=>p.purchaseToken)),it=jget(INTENT,null),h=home();
  for(const t of (r&&r.purchases)||[]){if(t.productIdentifier!==pid||!t.purchaseToken||(t.purchaseState&&String(t.purchaseState)!=='1'))continue;
   if(refused.has(t.purchaseToken)||known.has(t.purchaseToken))continue;
   if(t.appAccountToken&&t.appAccountToken!==s.user.id)continue;           // payé depuis un autre compte : il sera repris quand ce compte se connectera
   const target=it&&(!it.uid||it.uid===s.user.id)?it:h;if(!target||!target.source)continue;
   addPending({purchaseToken:t.purchaseToken,source:target.source,label:target.label||'Logement',uid:s.user.id,recovered:true})}}
 await processPending()}catch(_){}}
async function retryClick(){if(busy)return;busy=true;try{await recoverPurchases();await render()}catch(x){msg(x.message||'Validation non terminée ; réessayez.')}finally{busy=false}}

/* Suppression du compte (spec §8.6) */
async function deleteAccount(){if(busy)return;
 if(!confirm(W('Supprimer définitivement votre compte État des lieux ?\n\nLes logements, photos et PDF sauvegardés en ligne seront effacés tout de suite.\nLes états des lieux et PDF enregistrés sur ce téléphone restent.\nLa suppression ne rembourse pas automatiquement un achat Google Play.\nVitfix garde seulement une trace de chaque achat (numéro de commande, produit, dates, statut), sans lien avec votre compte, pour la comptabilité et les remboursements, pendant 10 ans.')))return;
 busy=true;try{const s=await ses();if(!s)throw Error('Connexion au réseau nécessaire pour supprimer le compte.');
  await api('/functions/v1/supprimer-compte',{method:'POST',body:'{}'},s.access_token);
  const u=s.user.id;clearMaps();setPending(pendingList().filter(p=>p.uid&&p.uid!==u));[LOCAL,ARCH,ARCHREF,INTENT,REFUSED,REFUSED+'_msg',REFUSED+'_auto'].forEach(k=>localStorage.removeItem(k));clearSession();setEmail('');delete H.free[u];H.unsent=H.unsent.filter(x=>x.uid!==u);saveHomes();
  // les autres versions signées n'existent plus en ligne : leurs photos encore sur le téléphone redeviennent visibles
  for(const k of ['attest_edl_v1',BEFORE]){const x=jget(k,null);if(x&&x._phMasq){delete x._phMasq;jset(k,x)}}const cs=curState();if(cs)delete cs._phMasq;
  msg('Compte supprimé. Les copies enregistrées sur ce téléphone restent.');await render()}
 catch(x){msg('La suppression n’a pas abouti : '+(x.message||'réessayez plus tard')+'. Vous pouvez aussi passer par '+DELETE_URL)}finally{busy=false}}

/* PDF signé : lien signé (préfixe /storage/v1), puis ouverture dans le lecteur PDF du téléphone (partage seulement en secours) */
// navigateur : l'onglet est ouvert dès le toucher, sinon il serait bloqué comme fenêtre surgissante
async function download(path){if(busy)return;busy=true;const tab=WEB?openTab('','_blank'):null;try{const s=await ses();if(!s){if(tab)tab.close();msg('Connexion nécessaire pour ouvrir le PDF.');return}
 const r=await api('/storage/v1/object/sign/edl-documents/'+enc(path),{method:'POST',body:JSON.stringify({expiresIn:300})},s.access_token),u=String(r.signedURL||r.signedUrl||'');
 const url=/^https?:/.test(u)?u:root+(u.startsWith('/storage/v1')?'':'/storage/v1')+u;
 const {Filesystem,Share,SavePdf}=P;
 if(Filesystem&&Share){const res=await tfetch(url,{},120000);if(!res.ok)throw Error();const buf=new Uint8Array(await res.arrayBuffer());let bin='';for(let i=0;i<buf.length;i+=0x8000)bin+=String.fromCharCode.apply(null,buf.subarray(i,i+0x8000));
  const f=await Filesystem.writeFile({path:'edl-'+path.split('/').pop(),data:btoa(bin),directory:'CACHE'});
  if(SavePdf)try{await SavePdf.open({path:f.uri});return}catch(x){msg(/NO_VIEWER/.test(String(x&&x.message||''))?'Aucune appli de ce téléphone n’ouvre les PDF : choisissez où l’envoyer ou le garder.':'Le PDF n’a pas pu s’ouvrir : choisissez une appli.')}
  await Share.share({title:'État des lieux (PDF signé)',url:f.uri});return}
 if(tab)tab.location=url;else openTab(url,'_blank')}catch(x){if(tab)tab.close();if(!/cancel/i.test(String(x&&x.message||'')))msg('PDF indisponible pour le moment.')}finally{busy=false}}

/* Restauration : dit ce qui sera remplacé ; ne supprime aucune photo du téléphone */
async function fetchPhotos(s,list){const files=[];for(let i=0;i<list.length;i+=4){const got=await Promise.all(list.slice(i,i+4).map(async p=>{const r=await tfetch(root+'/storage/v1/object/edl-photos/'+enc(p.path),{headers:{apikey:key,Authorization:'Bearer '+s.access_token}},120000);if(!r.ok)throw Error('Impossible de télécharger une photo.');return {...p,blob:await r.blob(),doc:'edl'}}));files.push(...got)}return files}
const phaseLab=p=>p==='sortie'?'de sortie':'d’entrée',labOf=d=>[d&&d.logadr,d&&d.logcp,d&&d.logville].map(x=>String(x||'').trim()).filter(Boolean).join(', ')||'Logement';
// Photos qui ne sont que dans d'autres versions signées de cet état des lieux (ou de son entrée) : la version signée restaurée ne les montre pas (d._phMasq, lu par le moteur).
// Une photo jamais envoyée en ligne reste toujours visible ; une photo masquée revient avec la version qui la contient
async function otherPhotos(s,row){const p=row.payload||{};if(!row.signed_at||!p.archived)return[];const own=new Set((p.photos||[]).map(x=>x.id)),out=new Set();
 for(const id of [...new Set([p.state.edlId,p.phase==='sortie'&&p.state.refId].filter(Boolean))])for(const r of await api('/rest/v1/edl_documents?'+qs({select:'id,photos:payload->photos,archived:payload->archived',owner_id:'eq.'+s.user.id,source_edl_id:'eq.'+id,signed_at:'not.is.null'}),{},s.access_token))
  if(r.archived)for(const x of r.photos||[])if(!own.has(x.id))out.add(x.id);
 return[...out].sort()}
async function restoreDoc(id){if(busy)return;busy=true;try{const s=await ses();if(!s)throw Error('Connectez-vous pour charger la sauvegarde.');
 const rows=await api('/rest/v1/edl_documents?'+qs({select:'id,payload,phase,lease_id,signed_at,created_at',id:'eq.'+id}),{},s.access_token);if(!rows.length)throw Error('Sauvegarde introuvable.');
 const row=rows[0],p=row.payload||{},st=Date.parse(p.updated_at||row.signed_at||row.created_at)||0;if(!p.state)throw Error('Cette sauvegarde ne contient pas les données de reprise.');const masq=await otherPhotos(s,row);if(masq.length)p.state._phMasq=masq;else delete p.state._phMasq;
 let cur=null;try{cur=JSON.parse(localStorage.getItem('attest_edl_v1')||'null')}catch(_){}
 let txt='Charger sur ce téléphone l’état des lieux '+phaseLab(p.phase)+' « '+labOf(p.state)+' » ('+(row.signed_at?'signé':'brouillon')+', enregistré en ligne le '+fmt(st)+', '+((p.photos||[]).length)+' photo(s)) ?\n\n';
 if(cur&&cur.edlId){const loc=local(cur.edlId);txt+='Il remplacera l’état des lieux ouvert sur ce téléphone : '+phaseLab(cur.phase)+' « '+labOf(cur)+' »'+(loc.t?' (modifié le '+fmt(loc.t)+')':'')+'.';if(cur.edlId===p.edlId&&Number(loc.t||0)>st)txt+='\nAttention : la version de ce téléphone est plus récente que celle en ligne.';txt+='\n\nUne copie de l’état des lieux remplacé reste gardée sur le téléphone (bouton « Revenir à l’état des lieux remplacé » dans « Mon compte »), et aucune photo du téléphone n’est supprimée.'}
 else txt+='Aucun état des lieux en cours sur ce téléphone n’est remplacé.';
 if(masq.length)txt+='\n\nLes photos qui ne sont que dans une autre version signée ne seront pas affichées ici. Pour les revoir, restaurez cette autre version.';
 if(!window.confirm(W(txt)))return;
 const files=await fetchPhotos(s,p.photos||[]);let entree=null;
 if(p.phase==='sortie'&&p.state.refId){const er=await api('/rest/v1/edl_documents?'+qs({select:'payload,signed_at',owner_id:'eq.'+s.user.id,source_edl_id:'eq.'+p.state.refId,phase:'eq.entree',order:'signed_at.desc.nullslast,created_at.desc',limit:'1'}),{},s.access_token);if(er.length&&er[0].payload&&er[0].payload.state){entree=er[0].payload.state;files.push(...await fetchPhotos(s,er[0].payload.photos||[]))}}
 if(!window.__attest||!window.__attest.edl||!window.__attest.edl.restore)throw Error('Le moteur de reprise est indisponible.');
 setLocal(p.edlId,{h:hash(p.state),t:st||Date.now(),rev:p.rev||'',synced:true,conflict:false});if(row.signed_at)markArchived(p.edlId,p.fingerprint);
 openHome(srcOf(p.state));if(row.signed_at){if(entree&&!lockOf(entree.edlId))H.lock[entree.edlId]=lockFrom(entree,entree.locs);setLock(p.state);markDone(p.state.edlId)}          // avant restore(), qui redessine l'écran
 await window.__attest.edl.restore(p.state,files,{entree});closePanel();msg('Sauvegarde chargée sur ce téléphone.')}catch(x){msg(x.message||'La restauration a échoué.')}finally{busy=false}}
// Retour à l'état des lieux remplacé : le moteur le rouvre et garde à son tour celui qui est ouvert (les photos du téléphone restent)
function undoHtml(){const b=jget(BEFORE,null);return b&&b.edlId?'<p><button type="button" data-undo>Revenir à l’état des lieux remplacé ('+esc(phaseLab(b.phase))+' « '+esc(labOf(b))+' »)</button></p>':''}
async function undoRestore(){if(busy)return;const b=jget(BEFORE,null);if(!b||!b.edlId){msg('Aucun état des lieux remplacé à rétablir.');return}
 if(!confirm(W('Revenir à l’état des lieux '+phaseLab(b.phase)+' « '+labOf(b)+' », remplacé lors de la dernière restauration ?\n\nL’état des lieux ouvert maintenant est gardé à sa place et pourra être rétabli de la même façon. Aucune photo du téléphone n’est supprimée.')))return;
 busy=true;try{if(!window.__attest||!window.__attest.edl||!window.__attest.edl.restore)throw Error('Le moteur de reprise est indisponible.');
 // les deux états sont échangés d'un coup ; au moindre refus d'écriture, chacun reprend sa place
 const c=localStorage.getItem('attest_edl_v1')||'{}',bs=JSON.stringify(b),defaire=()=>{try{localStorage.setItem('attest_edl_v1',c);localStorage.setItem(BEFORE,bs)}catch(_){}};
 try{localStorage.setItem(BEFORE,c);localStorage.setItem('attest_edl_v1',bs)}catch(_){defaire();closePanel();msg('Mémoire pleine : l’état des lieux ouvert ne peut pas être gardé, rien n’a été remplacé. Supprimez des photos ou d’anciens états des lieux, puis réessayez.');return}
 // logement ouvert, encore vide et inconnu en ligne : mis de côté pour le prochain ; celui que l'on reprend n'est plus en réserve
 const d=curState(),vide=d&&d.edlId!==b.edlId&&!Array.isArray(d.rooms)&&!window.__attest.edl.photos().length&&!local(d.edlId).rev,id=d&&d.edlId,phDel=d&&d._phDel;
 try{await window.__attest.edl.restore(b,[],{})}catch(x){defaire();throw x}
 if(vide)release(id,phDel);H.spare=H.spare.filter(x=>x.edlId!==b.edlId);saveHomes();closePanel();msg('État des lieux remplacé rétabli sur ce téléphone.')}catch(x){msg(x.message||'Le retour en arrière a échoué.')}finally{busy=false}}

/* Synchro des brouillons d'un logement acheté (spec §8.2) */
const enabled=()=>!!uid();                                                  // la sauvegarde fait partie de l'achat ; rien ne part sans logement acheté (map, activeEnt)
let draftTimer=null,draftPending=null,draftBusy=false,draftTry=0,warned=false;
const refusedWarned=new Set();                                              // états des lieux dont le refus définitif a déjà été annoncé
const archiving=new Set();                                                  // états des lieux dont la version signée est en cours d'envoi : aucun brouillon ne part
function scheduleDraft(ms){if(draftTimer)clearTimeout(draftTimer);draftTimer=setTimeout(()=>{draftTimer=null;syncDraft()},ms)}
// Appelé par le moteur à chaque enregistrement : rien ne part sans logement acheté connu sur cet appareil, ni quand rien n'a changé
function queueDraft(state,files){try{if(!enabled()||!state||!state.edlId||!uid()||!map(srcOf(state))||archived()[state.edlId]||archiving.has(state.edlId)||!sameHome(srcOf(state),state))return;
 const h=hash(state),loc=local(state.edlId);if(loc.h===h&&(loc.synced||loc.refused===h))return;if(loc.h!==h)setLocal(state.edlId,{h,t:Date.now(),synced:false});
 draftPending={state:JSON.parse(JSON.stringify(state)),files:(files||[]).slice(),h,t:local(state.edlId).t};scheduleDraft(1400)}catch(_){}}
const strip=p=>{if(!p)return null;const {previous,...rest}=p;return rest};
async function syncDraft(){if(draftBusy||!draftPending)return;const item=draftPending;draftPending=null;draftBusy=true;let again=false;try{
 if(!enabled())return;const s=await ses();if(!s){again=!!ss();return}
 const d=item.state,src=srcOf(d),lease=map(src);if(!lease||archived()[d.edlId]||archiving.has(d.edlId))return;
 if(!await activeEnt(s,lease)){localStorage.removeItem(mk+src);return}
 const tok=s.access_token,u=s.user.id,loc=local(d.edlId),country=(window.__attest&&window.__attest.edl.pays&&window.__attest.edl.pays())||'fr';
 const all=await api('/rest/v1/edl_documents?'+qs({select:'id,payload,signed_at',owner_id:'eq.'+u,source_edl_id:'eq.'+d.edlId,order:'created_at.desc'}),{},tok);
 const row=all.find(r=>!r.signed_at)||null;
 if(!row&&all.length)return;                                                // déjà signé en ligne : jamais de nouveau brouillon à côté
 const sp=row&&row.payload||null,srev=sp&&sp.rev||'',st=sp&&Date.parse(sp.updated_at)||0,own=!!srev&&srev===loc.rev;
 // Version en ligne modifiée ailleurs et plus récente : on n'écrase rien
 if(row&&!own&&st>Number(item.t||0)){setLocal(d.edlId,{conflict:true});if(!warned){warned=true;msg('Une version plus récente de cet état des lieux est en ligne (modifiée sur un autre appareil). Rien n’a été écrasé : ouvrez « Mon compte » pour la récupérer.')}return}
 // photos effacées volontairement sur un appareil (notées par le moteur dans d._phDel) : retirées de la liste en ligne
 const gone=new Set(d._phDel||[]),allOld=sp&&Array.isArray(sp.photos)?sp.photos:[],oldPh=allOld.filter(p=>!gone.has(p.id)),dropped=allOld.filter(p=>gone.has(p.id)),known=new Set(oldPh.map(p=>p.id)),rev=newRev();
 const payload={edlId:d.edlId,date:d.edlDate||'',phase:d.phase||'entree',state:d,photos:oldPh,updated_at:new Date(item.t||Date.now()).toISOString(),rev,previous:row?(own?(sp.previous||null):strip(sp)):null};
 let id,cond;
 if(row){id=row.id;cond=srev?'eq.'+srev:'is.null'}
 else{if(archiving.has(d.edlId))return;const r=await api('/rest/v1/edl_documents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({owner_id:u,lease_id:lease,source_edl_id:d.edlId,phase:payload.phase,country_code:country,payload})},tok);id=r[0]&&r[0].id;cond='eq.'+rev;if(!id)throw Error()}
 const added=[];for(const p of item.files){if(!p.blob||known.has(p.id)||gone.has(p.id))continue;const path=u+'/'+id+'/'+enc(p.id)+'.jpg',up=await tfetch(root+'/storage/v1/object/edl-photos/'+enc(path),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+tok,'Content-Type':'image/jpeg','x-upsert':'true'},body:p.blob},120000);if(!up.ok)throw Error();added.push({id:p.id,room:p.room||'',edl:p.edl||'',phase:p.phase||'',date:p.date||'',path,w:p.w||0,h:p.h||0,t:p.t||0})}
 // photos : celles déjà en ligne (même venues d'un autre appareil) sont gardées, sauf celles effacées ; celles du téléphone s'ajoutent
 payload.photos=[...oldPh,...added];if(archiving.has(d.edlId))return;
 const out=await api('/rest/v1/edl_documents?'+qs({id:'eq.'+id,'payload->>rev':cond}),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({lease_id:lease,phase:payload.phase,country_code:country,payload})},tok);
 if(!out.length){again=true;return}                                       // modifiée entre-temps : on recompare au prochain essai
 // fichiers des photos effacées : supprimés du stockage, sauf s'ils servent encore à la version précédente gardée
 const keepPrev=new Set(((payload.previous&&payload.previous.photos)||[]).map(p=>p.path));for(const p of dropped)if(p.path&&!keepPrev.has(p.path))tfetch(root+'/storage/v1/object/edl-photos/'+enc(p.path),{method:'DELETE',headers:{apikey:key,Authorization:'Bearer '+tok}}).catch(()=>{});
 setLocal(d.edlId,{rev,conflict:false,refused:'',synced:local(d.edlId).h===item.h});draftTry=0
}catch(x){
 // refus définitif : pas de nouvel essai pour ce contenu ; la prochaine modification sera proposée une fois
 if(refusedByServer(x)){const id=item.state.edlId;setLocal(id,{refused:item.h});if(!refusedWarned.has(id)){refusedWarned.add(id);msg(tooBig(x)?'Cet état des lieux dépasse la taille acceptée par la sauvegarde en ligne (3 Mo de texte et de signatures, photos non comprises). Il reste enregistré sur ce téléphone, mais il n’est pas copié en ligne.':'La sauvegarde en ligne a refusé ce brouillon ('+(x.message||'refus du serveur')+'). Il reste enregistré sur ce téléphone.')}}
 else again=true}finally{draftBusy=false;if(again&&!draftPending){draftPending=item;draftTry++;scheduleDraft(Math.min(300000,5000*2**Math.min(draftTry,6)))}else if(draftPending&&!draftTimer)scheduleDraft(900)}}
function queueCurrentDraft(){try{const e=window.__attest&&window.__attest.edl;if(e){const x=e.state();if(x.view==='edl')queueDraft(x.d,e.photos?e.photos():[])}}catch(_){}}

/* Archive du PDF signé : appelée sans attente par le moteur ; une seule version signée par contenu (empreinte m.fingerprint, sinon sameSigned) */
const inflight=new Set(),ARCHREF='edl_cloud_archive_refused_v2';             // versions signées refusées par le serveur (limite de 5) : pas renvoyées ; v2 oublie les refus de doublons d'avant la 1.7.7
async function archive(pdf,m){if(!enabled()||!m||!m.edlId)return;const fp=m.fingerprint||'',k=m.edlId+'|'+fp;if(fp&&archived()[m.edlId]===fp)return;if(fp&&(jget(ARCHREF,{})||{})[m.edlId]===fp){msg('Le PDF reste sur ce téléphone. Cette version signée n’est pas copiée en ligne : la sauvegarde en garde 5 au plus par état des lieux d’entrée ou de sortie d’un logement.');return}if(inflight.has(k))return;inflight.add(k);archiving.add(m.edlId);
 try{if(draftPending&&draftPending.state.edlId===m.edlId)draftPending=null;for(let i=0;draftBusy&&i<400;i++)await new Promise(r=>setTimeout(r,50));
  const s=await ses();if(!s){if(map(srcOf(m)))msg('Le PDF reste sur ce téléphone. La copie en ligne n’a pas pu être faite : vérifiez la connexion internet et votre compte, puis enregistrez de nouveau le PDF.');return}const tok=s.access_token,u=s.user.id,src=srcOf(m);let lease=map(src);if(!lease){await refreshAccount();lease=map(src)}if(!lease)return;
  if(!await activeEnt(s,lease))return;
  const rows=await api('/rest/v1/edl_documents?'+qs({select:'id,payload,signed_at',owner_id:'eq.'+u,source_edl_id:'eq.'+m.edlId,order:'created_at.desc'}),{},tok);
  const same=rows.find(r=>r.signed_at&&r.payload&&(fp&&r.payload.fingerprint===fp||sameSigned(r.payload,m)))||null;
  if(same&&same.payload.archived){markArchived(m.edlId,fp);return}
  const base=same||rows.find(r=>!r.signed_at)||null,payload={edlId:m.edlId,date:m.date,phase:m.phase,state:m.payload||{},photos:[],fingerprint:fp,updated_at:new Date().toISOString(),rev:newRev(),archived:false};
  const rec={lease_id:lease,phase:m.phase,country_code:m.countryCode||'fr',payload,signed_at:new Date().toISOString()};let id;
  if(base){id=base.id;await api('/rest/v1/edl_documents?id=eq.'+id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(rec)},tok)}
  else{const r=await api('/rest/v1/edl_documents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...rec,owner_id:u,source_edl_id:m.edlId})},tok);id=r[0]&&r[0].id;if(!id)throw Error('document introuvable')}
  // photos déjà envoyées sous ce document (brouillon) : réutilisées, pas renvoyées
  const known=new Map(((base&&base.payload&&base.payload.photos)||[]).filter(p=>String(p.path||'').startsWith(u+'/'+id+'/')).map(p=>[p.id,p])),meta=[];
  for(const p of (m.photos||[])){if(known.has(p.id)){meta.push(known.get(p.id));continue}if(!p.blob)continue;const path=u+'/'+id+'/'+enc(p.id)+'.jpg',up=await tfetch(root+'/storage/v1/object/edl-photos/'+enc(path),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+tok,'Content-Type':'image/jpeg','x-upsert':'true'},body:p.blob},120000);if(!up.ok)throw Error('transfert d’une photo');meta.push({id:p.id,room:p.room||'',edl:p.edl||'',phase:p.phase||'',date:p.date||'',path,w:p.w||0,h:p.h||0,t:p.t||0})}
  const pdfPath=u+'/'+id+'.pdf';
  await api('/rest/v1/edl_documents?id=eq.'+id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({pdf_object_path:pdfPath})},tok);
  const up=await tfetch(root+'/storage/v1/object/edl-documents/'+enc(pdfPath),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+tok,'Content-Type':'application/pdf','x-upsert':'true'},body:new Blob([pdf],{type:'application/pdf'})},120000);if(!up.ok)throw Error('transfert du PDF');
  payload.photos=meta;payload.archived=true;
  await api('/rest/v1/edl_documents?id=eq.'+id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({payload})},tok);
  // le lien du bail (entry_document_id / exit_document_id) est posé par le serveur dans la même écriture
  markArchived(m.edlId,fp);msg('PDF signé, données et photos sauvegardés en ligne.')}
 catch(x){if(refusedByServer(x)){if(fp&&/Limite atteinte/i.test(x.message||'')){const r=jget(ARCHREF,{})||{};r[m.edlId]=fp;jset(ARCHREF,r);msg('Le PDF reste sur ce téléphone. Il n’est pas copié en ligne : la sauvegarde garde au plus 5 versions signées par état des lieux d’entrée ou de sortie d’un logement, et ce nombre est atteint.')}
  else msg('Le PDF reste sur ce téléphone. La sauvegarde en ligne a refusé la copie ('+(x.message||'refus du serveur')+').')}
  else msg('Le PDF reste sur ce téléphone. La copie en ligne n’a pas pu être faite'+(x&&x.message?' ('+x.message+')':'')+' : elle sera retentée au prochain enregistrement du PDF.')}
 finally{inflight.delete(k);if(![...inflight].some(x=>x.startsWith(m.edlId+'|')))archiving.delete(m.edlId)}}

window.EDLCloud={enabled,noAds,queueDraft,archive,open,canOpen,gate,keepId,release,produced};
ensure();
const wake=()=>{refreshAccount().then(()=>recoverPurchases()).then(async()=>{if(gateOn&&canOpen(curState()))finishGate();const s=await ses();if(s)await flushProduced(s)}).catch(()=>{})};
wake();
if(P.App&&P.App.addListener)P.App.addListener('resume',wake);
if(WEB){document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake()});
 // deux onglets : celui qui n'a pas la dernière version se recharge, sinon il écraserait le travail de l'autre
 window.addEventListener('storage',e=>{if((e.key==='attest_edl_v1'||e.key===HOMES)&&e.newValue&&e.newValue!==e.oldValue)location.reload()});
 if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{})}
})();
