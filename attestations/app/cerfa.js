/* Attestations faciles — formulaires CERFA officiels, remplis sur le PDF de l'administration.
   Chargé AVANT app.js, par l'appli Attestations seulement (État des lieux et Signalement n'en ont pas besoin).
   app.js appelle ATTEST_CERFA(api) juste après avoir construit DOCS ; api.d = réponses du document ouvert. */
window.ATTEST_CERFA=A=>{
const {clean1,esc,fr,today,addD,encoder,personFields,pName,fnPart,splitAdr,finish,YN,padBox,sigImg,sigChoix,sigEtat}=A;
const has=(k,v)=>Array.isArray(A.d[k])&&A.d[k].includes(v);
const digits=s=>String(s||'').replace(/\D/g,'');
const up=s=>clean1(s).toLocaleUpperCase('fr-FR');
const dmy=v=>{if(!v)return '';const[y,m,j]=v.split('-');return j+m+y};
const add=(entry,cat,kw,src,doc)=>{A.CATALOG.push(entry);let c=A.CATS.find(x=>x[0]===cat);if(!c){c=[cat,[]];A.CATS.push(c)}c[1].push(entry.id);A.KW[entry.id]=kw;A.SOURCES[entry.id]=src;A.DOCS[entry.id]=doc};

/* La police du PDF ne connaît que les lettres d'Europe de l'Ouest : « Ł », « ş », « ğ »… deviennent « L », « s », « g » au lieu de disparaître */
const lettres=(font,s)=>[...String(s||'')].map(c=>{try{font.encodeText(c);return c}catch(e){return {Ł:'L',ł:'l',Đ:'D',đ:'d',ı:'i',Ħ:'H',ħ:'h'}[c]||(/\p{L}/u.test(c)?c.normalize('NFD').replace(/\p{M}/gu,''):c)}}).join('');
/* « 12 Côte des Neiges » : le « C » n'est pas une extension (12 C) ; « 12-14 rue du Port » : le numéro est « 12-14 » */
const adr=s=>{const n=clean1(s).match(/^(\d+(?:\s*[-\/]\s*\d+)+)[\s,]+(.*)$/);if(n)return {...splitAdr(n[2]),num:n[1].replace(/\s/g,'')};const m=clean1(s).match(/^(\d+)\s*([A-D][À-ÿ].*)$/i);return m?{...splitAdr(m[2]),num:m[1]}:splitAdr(s)};
/* Stylo : écrit sur une ou plusieurs pages identiques du formulaire (coordonnées PDF, origine en bas à gauche) */
async function ouvrir(file){
 const {PDFDocument,StandardFonts,rgb}=PDFLib;
 const r=await fetch(file);if(!r.ok)throw new Error('formulaire introuvable');
 const pdf=await PDFDocument.load(await r.arrayBuffer()),font=await pdf.embedFont(StandardFonts.Helvetica),enc=s=>encoder(font)(lettres(font,s)),color=rgb(.04,.16,.45);
 const stylo=pages=>{
  const put=(t,x,y,size)=>pages.forEach(p=>p.drawText(t,{x,y,size,font,color}));
  return {
   // texte sur une ligne : réduit pour tenir dans la largeur w
   txt(s,x,y,w,size=9.5){let t=enc(clean1(s));if(!t)return;while(size>4.5&&font.widthOfTextAtSize(t,size)>w)size-=.25;while(t.length>1&&font.widthOfTextAtSize(t,size)>w)t=t.slice(0,-1);put(t,x,y,size)},
   // texte sur deux lignes si besoin (y1 au-dessus de y2)
   deux(s,x,y1,y2,w,size=9){const m=enc(clean1(s)).split(' ');let l='';while(m.length&&font.widthOfTextAtSize((l+' '+m[0]).trim(),size)<=w)l=(l+' '+m.shift()).trim();if(!l)return this.txt(s,x,y1,w,size);this.txt(l,x,y1,w,size);this.txt(m.join(' '),x,y2,w,size)},
   // un caractère par case ; bords = abscisses des côtés de chaque case [[gauche,droite],…]
   cases(s,bords,y,size=10){[...enc(clean1(s))].slice(0,bords.length).forEach((c,i)=>{if(c!==' ')put(c,(bords[i][0]+bords[i][1]-font.widthOfTextAtSize(c,size))/2,y,size)})},
   croix(x,y,r=2.7){for(const p of pages){p.drawLine({start:{x:x-r,y:y-r},end:{x:x+r,y:y+r},thickness:1.3,color});p.drawLine({start:{x:x-r,y:y+r},end:{x:x+r,y:y-r},thickness:1.3,color})}}
  };
 };
 return {pdf,font,enc,pages:pdf.getPages(),stylo};
}
/* Formulaire officiel qui a déjà des champs : on les remplit, puis on les fige. Un nom de champ inconnu est une erreur (jamais passée sous silence). */
async function champs(file){
 const o=await ouvrir(file),{pdf,font,enc}=o,form=pdf.getForm();
 return {...o,form,
  set(n,v,size=9.5){const f=form.getTextField(n);let s=enc(clean1(v));const ml=f.getMaxLength();if(ml)s=s.slice(0,ml);
   if(!f.isMultiline()&&!f.isCombed()){const w=f.acroField.getWidgets()[0].getRectangle().width-5;while(s.length>1&&font.widthOfTextAtSize(s,4.5)>w)s=s.slice(0,-1)}f.setText(s);if(!s)return;
   if(!f.isMultiline()&&!f.isCombed()){const w=f.acroField.getWidgets()[0].getRectangle().width-5;while(size>4.5&&font.widthOfTextAtSize(s,size)>w)size-=.25}f.setFontSize(size)},
  coche(n){form.getCheckBox(n).check()},
  choix(n,v){form.getRadioGroup(n).select(v)},
  async finir(titre){for(const f of form.getFields())if(f instanceof PDFLib.PDFButton)form.removeField(f);form.updateFieldAppearances(font);form.flatten();pdf.setTitle(titre);return finish(pdf)}};
}
/* Signature : la personne choisit (doigt, stylo puis scan, stylo). Clés « siga » et « sigb ». Jamais au doigt pour le vote par procuration (signé devant l'autorité). */
const signer=async(o,page,cle,x,y,w,h)=>{const g=sigImg(cle);if(!g)return;const im=await o.pdf.embedPng(g.u),k=Math.min(w/im.width,h/im.height);page.drawImage(im,{x,y:y+(h-im.height*k)/2,width:im.width*k,height:im.height*k})};
const signaturesHTML=(a,b)=>sigChoix('papier','Le stylo est plus sûr en cas de contestation.')+padBox('sigT','siga',a,'Facultatif')+padBox('sigB','sigb',b,'Facultatif');
const signaturesRecap=(a,b)=>[[a,sigEtat('siga')],[b,sigEtat('sigb')]];
/* Formulaire remis à une administration ou à un organisme : la signature au doigt n'est pas interdite, mais elle peut être refusée. L = [[clé, libellé], …] */
const signesHTML=(L,plus='')=>sigChoix('cerfa','<b>Une signature au doigt peut être refusée</b> : le stylo est plus sûr.'+(plus&&' '+plus))+L.map(([k,l])=>padBox(k==='siga'?'sigT':'sigB',k,l,'Facultatif')).join('');
const signesRecap=L=>L.map(([k,l])=>[l,sigEtat(k)]);
const auDoigt=(...k)=>k.every(x=>A.d[x+'t']);
const PADS=[['sigT','siga'],['sigB','sigb']];
const suite=(x0,pas,n)=>Array.from({length:n},(_,i)=>[x0+i*pas,x0+(i+1)*pas]);
const paires=(...x)=>x.flatMap(([a,b,n])=>suite(a,(b-a)/n,n));

/*DOC vehicule*/
/* ================= Vendre ou donner un véhicule (Cerfa 15776*02, 2 exemplaires identiques) ================= */
const VEH_SIG=[['siga','Signature de l’ancien propriétaire'],['sigb','Signature du nouveau propriétaire']];
const morale=p=>A.d[p+'type']==='morale';
const partie=p=>morale(p)?clean1(A.d[p+'rs']):[up(A.d[p+'nom']),clean1(A.d[p+'usage'])&&'(usage : '+up(A.d[p+'usage'])+')',clean1(A.d[p+'prenom'])].filter(Boolean).join(' ');
const cotit=p=>!morale(p)&&A.d[p+'co']==='oui'?[up(A.d[p+'conom']),clean1(A.d[p+'coprenom'])].filter(Boolean).join(' '):'';
const partieChamps=(p,naiss)=>{const phys=x=>x[p+'type']!=='morale',[civ,noms,...reste]=personFields(p,{birth:naiss});
 const nn=naiss?[{...reste.shift(),if:phys}]:[];
 return [{k:p+'type',l:'C’est…',ty:'radio',o:[['phys','Un particulier ou un entrepreneur individuel'],['morale','Une société, une association…']]},
  {...civ,if:phys},{...noms,if:phys},{k:p+'usage',l:'Nom d’usage',ty:'text',h:'Facultatif. Exemple : nom d’épouse ou d’époux.',if:phys},
  {k:p+'rs',l:'Nom de la société ou de l’association',ty:'text',if:x=>x[p+'type']==='morale'},...nn,
  {k:p+'siret',l:'N° SIRET',ty:'tel',h:'14 chiffres. Laissez vide si vous n’en avez pas.'},...reste,
  {k:p+'co',l:naiss?'La future carte grise sera-t-elle à deux noms ?':'La carte grise est-elle à deux noms ?',ty:'radio',o:YN,if:phys},
  {row:[{k:p+'coprenom',l:'Prénom du cotitulaire',ty:'text'},{k:p+'conom',l:'Nom du cotitulaire',ty:'text',h:'S’il y en a d’autres, ajoutez-les à la main sur le PDF.'}],if:x=>phys(x)&&x[p+'co']==='oui'}].map(f=>f.row&&f.row.some(x=>x.k===p+'ville')?{row:f.row.map(x=>x.k===p+'ville'?{...x,h:'À l’étranger, ajoutez le pays.'}:x)}:f)};
const detruit=()=>A.d.usagev==='destruction';
const finDecl=()=>addD(A.d.le||today,15);
add({id:'vehicule',t:'Vendre ou donner un véhicule',s:'Cerfa 15776*02 — certificat de cession, voiture, moto, scooter…'},'Véhicule',
 'vehicule voiture auto automobile moto scooter camionnette utilitaire caravane remorque vente vendre don donner ceder cession certificat carte grise immatriculation acheteur vendeur occasion casse epave destruction vhu cerfa 15776 02 ants histovec',
 ['Certificat de cession d’un véhicule d’occasion (Cerfa 15776*02)',A.SP+'R20300','service-public.gouv.fr'],{
 key:'attest_vehicule_v1',title:'Vendre ou donner un véhicule',sub:'Cerfa 15776*02 — certificat de cession',
 init:x=>{if(!x.a_type)x.a_type='phys';if(!x.b_type)x.b_type='phys';if(!x.usagev)x.usagev='ceder';if(!x.cgformat)x.cgformat='nouveau'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Quand vous vendez ou donnez un véhicule, vous et le nouveau propriétaire signez un <b>certificat de cession</b>. L’appli remplit pour vous les <b>deux exemplaires</b> du formulaire officiel <b>Cerfa n° 15776*02</b> : un pour vous, un pour l’acheteur.</p></div>
 <div class="note warn"><p><b>Préparez aussi, pour l’acheteur :</b></p><ul>
  <li>la <b>carte grise</b>, barrée, avec « vendu le » (ou « cédé le »), la date, l’heure et votre signature. Pour la casse, ajoutez « <b>pour destruction</b> » ;</li>
  <li>le <b>certificat de situation administrative</b> de moins de 15 jours, gratuit sur <a href="https://histovec.interieur.gouv.fr" target="_blank" rel="noopener">HistoVec</a> ;</li>
  <li>le <b>contrôle technique</b>, si vous vendez ou donnez à un particulier une voiture, une camionnette ou un camping-car de plus de 4 ans, ou une moto ou un scooter de plus de 5 ans. Il doit avoir <b>moins de 6 mois le jour où l’acheteur demande sa carte grise</b> (2 mois si une contre-visite est demandée).</li></ul>
  <p>Un véhicule qui ne roule plus ne se vend qu’à un professionnel.</p>
  <p>Gardez la carte grise sous la main : elle sert à remplir l’étape suivante.</p></div>`,fields:[]},
  {t:'Le véhicule',pre:()=>`<div class="note"><p>Les lettres entre parenthèses sont celles de la carte grise.</p></div>`,fields:[
   {k:'plaque',l:'(A) Numéro d’immatriculation',ty:'text',ph:'AB-123-CD'},
   {k:'vin',l:'(E) Numéro d’identification du véhicule',ty:'text',h:'17 caractères en général.'},
   {k:'mec',l:'(B) Date de première immatriculation',ty:'date'},
   {row:[{k:'marque',l:'(D.1) Marque',ty:'text'},{k:'denom',l:'(D.3) Modèle',ty:'text',h:'Dénomination commerciale'}]},
   {row:[{k:'typev',l:'(D.2) Type, variante, version',ty:'text'},{k:'genre',l:'(J.1) Genre',ty:'text',h:'VP pour une voiture'}]},
   {k:'km',l:'Kilométrage au compteur',ty:'tel'}]},
  {t:'La carte grise',fields:[
   {k:'cg',l:'Avez-vous la carte grise du véhicule ?',ty:'radio',o:YN},
   {k:'cgformat',l:'Format du numéro d’immatriculation',ty:'radio',o:[['nouveau','AB-123-CD'],['ancien','123 AB 45 (ancien format)']],if:x=>x.cg==='oui'},
   {k:'formule',l:'Numéro de formule',ty:'text',h:'Sur le premier volet de la carte grise. 11 caractères, il commence par 20.',if:x=>x.cg==='oui'&&x.cgformat!=='ancien'},
   {k:'cgdate',l:'(I) Date de la carte grise',ty:'date',if:x=>x.cg==='oui'&&x.cgformat==='ancien'},
   {k:'cgmotif',l:'Pourquoi n’avez-vous pas la carte grise ?',ty:'text',h:'Exemple : « perdue, déclaration de perte faite le… ».',if:x=>x.cg==='non'}]},
  {t:'L’ancien propriétaire (vendeur ou donateur)',fields:partieChamps('a_',false)},
  {t:'Le nouveau propriétaire',fields:partieChamps('b_',true)},
  {t:'La cession',fields:[
   {k:'usagev',l:'Le véhicule est…',ty:'radio',o:[['ceder','Vendu ou donné'],['destruction','Cédé pour être détruit (casse agréée)']]},
   {k:'le',l:'Date de la cession',ty:'date',def:()=>today},
   {k:'heure',l:'Heure de la cession',ty:'time'},
   {k:'vhu',l:'N° d’agrément de la casse (centre VHU)',ty:'text',if:x=>x.usagev==='destruction'},
   {k:'certif',l:'L’ancien propriétaire certifie (cochez ce qui est vrai)',ty:'check',o:[['situation','Avoir remis au nouveau propriétaire le certificat de situation administrative de moins de 15 jours'],['transfo','Que le véhicule n’a pas subi de transformation notable']]},
   {k:'certifvhu',l:'Pour la casse, l’ancien propriétaire certifie aussi',ty:'check',o:[['oui','Que le véhicule est cédé pour destruction à un professionnel agréé']],if:x=>x.usagev==='destruction'},
   {k:'b_certif',l:'Le nouveau propriétaire certifie (cochez ce qui est vrai)',ty:'check',o:[['acquerir','Acquérir le véhicule à la date et à l’heure indiquées'],['informe','Avoir été informé de la situation administrative du véhicule']]},
   {k:'faita',l:'Fait à',ty:'text'},
   {k:'oppose',l:'Prospection commerciale',ty:'check',o:[['oui','Je m’oppose à la réutilisation de mes données personnelles à des fins de prospection commerciale']]}],
   post:()=>signesHTML(VEH_SIG,'Cotitulaires : chacun signe, au stylo pour le second. Société : ajoutez au stylo le nom et la qualité du signataire, et le cachet.'),pads:PADS,recapRows:()=>signesRecap(VEH_SIG)},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[];if(!clean1(d.plaque))m.push('immatriculation');if(!clean1(d.vin))m.push('numéro d’identification');else if(d.mec>='1990'&&clean1(d.vin).replace(/\s/g,'').length!==17)m.push('numéro d’identification à vérifier (17 caractères)');if(!d.mec)m.push('date de première immatriculation');if(!clean1(d.marque))m.push('marque');if(!clean1(d.km))m.push('kilométrage');
  if(!d.cg)m.push('présence de la carte grise');else if(d.cg==='non'?!clean1(d.cgmotif):d.cgformat==='ancien'?!d.cgdate:!clean1(d.formule))m.push(d.cg==='non'?'motif d’absence de la carte grise':d.cgformat==='ancien'?'date de la carte grise':'numéro de formule');
  for(const [p,n] of [['a_','ancien propriétaire'],['b_','nouveau propriétaire']])if(!(morale(p)?clean1(d[p+'rs']):clean1(d[p+'nom'])&&clean1(d[p+'prenom']))||!clean1(d[p+'adr'])||!clean1(d[p+'ville']))m.push(n+' (nom et adresse)');else{if(!clean1(d[p+'cp']))m.push(n+' (code postal)');if(!morale(p)&&!d[p+'civ'])m.push(n+' (civilité)');if(!morale(p)&&d[p+'co']==='oui'&&!clean1(d[p+'conom']))m.push(n+' (nom du cotitulaire)')}
  if(!morale('b_')&&(!d.b_naiss||!clean1(d.b_naisslieu)))m.push('naissance du nouveau propriétaire');if(!clean1(d.faita))m.push('fait à');
  if(!d.heure)m.push('heure de la cession');if(!has('certif','situation'))m.push('certificat de situation administrative à remettre');if(!(d.b_certif||[]).length)m.push('ce que certifie le nouveau propriétaire');if(detruit()&&!has('certifvhu','oui'))m.push('cession pour destruction à certifier');if(detruit()&&!clean1(d.vhu))m.push('n° d’agrément de la casse');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main, sur les deux exemplaires.',
 mailHint:'mail de l’acheteur',
 reminders:()=>detruit()?[]:[{t:'Déclarer la vente ou le don du véhicule',date:finDecl(),desc:'Dernier jour pour déclarer la cession en ligne sur le site de l’ANTS (ants.gouv.fr). Remettez ensuite le code de cession à l’acheteur.'}],
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Imprimez les 2 pages.</b> ${auDoigt('siga','sigb')?'Les deux signatures au doigt y figurent. Si l’acheteur ou l’administration les refuse, effacez-les à l’étape de signature, refaites le PDF et signez au stylo.':auDoigt('siga')||auDoigt('sigb')?`Il manque la signature ${auDoigt('siga')?'du nouveau':'de l’ancien'} propriétaire, <b>à la main</b> sur chaque page.`:'Signez-les <b>à la main</b>, vous et le nouveau propriétaire.'}${cotit('a_')||cotit('b_')?' <b>Les cotitulaires signent aussi</b>, au stylo.':''} Une société ajoute le nom et la qualité du signataire, et son cachet.</li>
  ${detruit()?`<li>Gardez l’<b>exemplaire 1</b>. Remettez à la casse l’<b>exemplaire 2</b>, le certificat de situation administrative et la carte grise, barrée avec « cédé le … <b>pour destruction</b> » et votre signature. Remplissez, découpez et gardez le <b>coupon détachable</b>.</li>
  <li>La casse déclare souvent elle-même la remise du véhicule : <b>demandez-lui</b>. Sinon, déclarez-la sur <a href="https://ants.gouv.fr" target="_blank" rel="noopener">ants.gouv.fr</a>, avec une copie de l’exemplaire 1.</li>
  <li>Gardez le <b>certificat de destruction</b> qu’elle vous remet.</li>`:`<li>Gardez l’<b>exemplaire 1</b>. Remettez à l’acheteur l’<b>exemplaire 2</b>, la carte grise barrée et signée, le certificat de situation administrative et, s’il est exigé, le contrôle technique.</li>
  <li>Remplissez et signez le <b>coupon détachable</b> de la carte grise, sans le découper : l’acheteur peut rouler avec pendant 1 mois en France. Inutile si l’acheteur est un professionnel de l’automobile.</li>
  <li><b>Déclarez la cession en ligne</b> sur <a href="https://ants.gouv.fr" target="_blank" rel="noopener">ants.gouv.fr</a>, ${finDecl()<today?`<b>dès maintenant</b> : le délai de 15 jours est dépassé depuis le ${fr(finDecl())}`:`au plus tard le <b>${fr(finDecl())}</b> (15 jours)`}. C’est obligatoire, même pour un don. Donnez tout de suite à l’acheteur le <b>code de cession</b> affiché à la fin : il est valable 15 jours.</li>
  <li>S’il garde le véhicule, l’acheteur a <b>1 mois</b> pour demander la carte grise à son nom.</li>`}
  <li>Prévenez votre <b>assureur</b>.</li></ul></div>`,
 fname:()=>{const n=fnPart(A.d.plaque);return `Certificat_cession_vehicule${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const d=A.d,v=[d.marque,d.denom].map(clean1).filter(Boolean).join(' ')||'véhicule',i=up(d.plaque);return {to:clean1(d.mailto),subj:`Certificat de cession — ${v}${i?' '+i:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint le certificat de cession (Cerfa 15776*02) du véhicule ${v}${i?', immatriculé '+i:''}, en deux exemplaires.${auDoigt('siga','sigb')?(cotit('a_')||cotit('b_')?' Les cotitulaires doivent encore le signer au stylo.':'')+(morale('a_')||morale('b_')?' Il reste à ajouter le nom et la qualité du signataire de la société, et son cachet.':''):' Il reste à l’imprimer et à le signer à la main.'}\n\nCordialement,\n${morale('a_')?clean1(d.a_rs):pName('a_')}`}},
 async build(){
  const d=A.d,{pdf,pages,stylo}=await ouvrir('cerfa_15776.pdf'),s=stylo(pages.slice(0,2)),coche=(x,y)=>s.croix(x+4,y+2.6),h=String(d.heure||'').split(':');
  const pl=up(d.plaque);s.cases(pl.length>9?pl.replace(/[\s-]/g,''):pl,suite(35.5,14.21,9),722.4);s.cases(up(d.vin).replace(/\s/g,''),suite(173.5,14.2,17),722.4);
  s.cases(dmy(d.mec),paires([440.5,463.7,2],[466.2,489.4,2],[491.9,537.7,4]),722.4);
  s.txt(d.marque,39,698.6,124);s.txt(d.typev,178,698.6,127);s.txt(d.genre,325,698.6,104);s.txt(d.denom,445,698.6,110);s.txt(d.km&&clean1(d.km).replace(/\s*km$/i,''),210,673.7,60);
  if(d.cg==='oui'){coche(35.5,641.8);
   if(d.cgformat==='ancien')s.cases(dmy(d.cgdate),paires([222.3,245.4,2],[247.9,271.1,2],[273.6,319.5,4]),622.6);
   else{let f=up(d.formule).replace(/[^A-Z0-9]/g,'');if(f.length>9)f=f.replace(/^20/,'');s.cases(f,suite(170.7,14.2,9),644.2)}}  // « 20 » est déjà imprimé
  if(d.cg==='non'){coche(337.5,644.5);s.deux(d.cgmotif,340,635.8,623.4,214,8)}
  const partieSur=(p,o)=>{ // o : décalage vertical du bloc « nouveau propriétaire »
   const m=morale(p),y=v=>v-o;
   if(m)coche(35.5,y(563.4));else{coche(35.5,y(573.4));if(d[p+'civ'])coche(d[p+'civ']==='m'?278.8:302.7,y(573.4))}
   const co=cotit(p);if(co){s.txt(partie(p),93,y(553.4),280,8);s.txt('et '+co,93,y(545.6),280,8)}else s.txt(partie(p),93,y(545.8),280);s.cases(digits(d[p+'siret']),suite(394.5,11.38,14),y(545.6));
  };
  const adresse=(p,o)=>{const a=adr(d[p+'adr']),y=v=>v-o,cp=clean1(d[p+'cp']),fr5=/^\d{5}$/.test(cp.replace(/\s/g,''));
   s.txt(a.num,111,y(514.6),37);s.txt(a.ext,159.5,y(514.6),37);s.txt(a.voie,208,y(514.6),65);s.txt(a.rest,285,y(514.6),271);
   if(fr5)s.cases(cp.replace(/\s/g,''),suite(107.5,14.28,5),y(494.4));s.txt([fr5?'':cp,d[p+'ville']].filter(Boolean).join(' '),194,y(494.6),362)};
  partieSur('a_',0);adresse('a_',0);partieSur('b_',331.9);adresse('b_',344.4);
  if(!morale('b_')){s.cases(dmy(d.b_naiss),paires([70.7,93.9,2],[96.4,119.6,2],[122.1,167.9,4]),191.5);s.txt(d.b_naisslieu,185.5,191.8,370)}
  coche(detruit()?235.5:184.7,467.4);
  s.cases(dmy(d.le||today),paires([46.8,70,2],[72.5,95.6,2],[98.1,144,4]),452.2);
  if(h.length===2){s.cases(h[0],suite(152.9,11.6,2),452.2);s.cases(h[1],suite(186.9,11.55,2),452.2)}
  if(has('certif','situation'))coche(35.5,418.1);if(has('certif','transfo'))coche(35.5,398.5);
  if(detruit()){if(has('certifvhu','oui'))coche(35.5,378.9);s.txt(d.vhu,144,370.6,100,9)}
  if(has('b_certif','acquerir'))coche(35.5,110.6);if(has('b_certif','informe'))coche(35.5,97.8);
  for(const y of [330,75.4]){s.txt(d.faita,66,y,110);s.txt(fr(d.le||today),196,y,78)}
  if(has('oppose','oui'))s.croix(514.6,17.2,3.6);
  for(const p of pages.slice(0,2)){await signer({pdf},p,'siga',395,281,160,27);await signer({pdf},p,'sigb',395,28,160,27)}
  pdf.setTitle('Certificat de cession d’un véhicule d’occasion (Cerfa 15776*02)');
  return finish(pdf);
 }
});
/*FIN vehicule*/
/*DOC fluides*/
/* ================= Fiche d'intervention fluides frigorigènes (Cerfa 15497*04, champs remplissables) ================= */
{
const nat=v=>has('nat',v),qte=v=>clean1(v).replace(/\s*(kg|t\b.*)$/i,''),nb=v=>{const s=qte(v).replace(/\s/g,'');return /^\d+([.,]\d+)?$/.test(s)?parseFloat(s.replace(',','.')):NaN};  // « 850 g » n'est pas 850 kg : refusé et signalé
const somme=(...k)=>{const t=k.map(x=>nb(A.d[x])).filter(n=>n>0);return t.length?String(Math.round(t.reduce((a,b)=>a+b,0)*1000)/1000).replace('.',','):''};
const controle=()=>nat('ctrlp')||nat('ctrlnp')||A.d.ctrl==='oui',fuite=()=>controle()&&A.d.fuite==='oui',charge=()=>A.d.fl_c==='oui',recup=()=>A.d.fl_r==='oui',traite=()=>recup()&&nb(A.d.qd)>0;
// Seuils imprimés sur le formulaire, rubrique 7 (kg pour les HCFC et HFO, tonnes équivalent CO2 pour les HFC et PFC)
const SEUILS={hcfc:[2,30,300],hfc:[5,50,500],hfo:[1,10,100]},taille=()=>nb(A.d.fam==='hfc'?A.d.teq:A.d.charge);
const tranche=()=>(SEUILS[A.d.fam]||[]).filter(s=>taille()>=s).length;  // 0 : sous le premier seuil
const frequence=()=>{const t=tranche(),p=A.d.perm;return !t||!p?0:(p==='oui'&&A.d.fam!=='hcfc'?[24,12,6]:[12,6,3])[t-1]};  // HCFC : la détection permanente n'allonge pas le délai
const signer2=()=>A.d.fam==='hcfc'?taille()>3:A.d.fam==='hfc'&&taille()>5;
const repare=()=>fuite()&&A.d.fam!=='hcfc'&&tranche()>0&&[1,2,3].some(i=>clean1(A.d['f'+i])&&A.d['r'+i]==='faite');  // règlement (UE) 2024/573, art. 4 § 5
const aReparer=()=>fuite()&&[1,2,3].some(i=>clean1(A.d['f'+i])&&A.d['r'+i]==='afaire');
const plusMois=(iso,n)=>{const [y,m,j]=iso.split('-').map(Number),fin=new Date(Date.UTC(y,m+n,0)).getUTCDate();return new Date(Date.UTC(y,m-1+n,Math.min(j,fin))).toISOString().slice(0,10)};
const identite=(p,h)=>[{k:p+'nom',l:'Nom ou raison sociale',ty:'text'},{k:p+'siret',l:'N° SIRET',ty:'tel',h},{k:p+'adr',l:'Adresse',ty:'text'},{row:[{k:p+'cp',l:'Code postal',ty:'tel'},{k:p+'ville',l:'Commune',ty:'text',h:'À l’étranger, ajoutez le pays.'}]}];
const signataire=(p,qui)=>({row:[{k:p+'sign',l:'Nom du signataire ('+qui+')',ty:'text'},{k:p+'qual',l:'Sa qualité',ty:'text',h:p==='op_'?'Exemple : technicien, gérant.':'Exemple : propriétaire, gérant.'}]});
const kg='En kilos. Exemple : 0,35 pour 350 g.';
const OBSMAX=900;
add({id:'fluides',t:'Fiche d’intervention fluides frigorigènes',s:'Cerfa 15497*04 — climatisation, pompe à chaleur, froid'},'Professionnels',
 'fluide frigorigene gaz frigoriste climaticien chauffagiste clim climatisation climatiseur pac pompe chaleur froid chambre froide fuite etancheite controle recharge recuperation maintenance entretien demantelement mise service r32 r410a hfc hfo hcfc trackdechets bsff cerfa 15497 04 pro professionnel',
 ['Fiche d’intervention fluides frigorigènes (Cerfa 15497*04)','https://entreprendre.service-public.gouv.fr/vosdroits/R43122','entreprendre.service-public.gouv.fr'],{
 key:'attest_fluides_v1',title:'Fiche d’intervention fluides',sub:'Cerfa 15497*04 — fluides frigorigènes',
 init:()=>{},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> L’opérateur (frigoriste, climaticien…) établit une fiche pour <b>chaque opération qui demande de manipuler un fluide frigorigène fluoré</b> sur un équipement, <b>quelle que soit la charge</b>. Le code de l’environnement l’impose pour les CFC, HCFC, HFC et PFC ; le formulaire prévoit aussi les HFO. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 15497*04</b>.</p></div>
 <div class="note"><p><b>Préparez :</b></p><ul>
  <li>votre <b>n° d’attestation de capacité</b> et votre SIRET ;</li>
  <li>le <b>fluide</b>, la <b>charge</b> en kilos et le <b>tonnage équivalent CO2</b> de l’équipement ;</li>
  <li>les <b>quantités</b> chargées et récupérées ;</li>
  <li>la référence du <b>détecteur de fuite</b> et des <b>contenants</b>, si vous en avez utilisé.</li></ul></div>
 <div class="note warn"><p><b>Quand ne pas l’utiliser ?</b></p><ul>
  <li>Pour les fluides naturels : propane (R-290), CO2 (R-744), ammoniac.</li>
  <li>Pour le fluide récupéré sur un équipement <b>hors d’usage</b> pris en charge par la filière des véhicules hors d’usage ou des déchets d’équipements électriques et électroniques.</li>
  <li>À la place du <b>bordereau Trackdéchets</b> (BSFF) : cette fiche ne le remplace pas.</li></ul></div>`,fields:[]},
  {t:'L’opérateur (vous)',fields:[...identite('op_','14 chiffres.'),{k:'capa',l:'N° d’attestation de capacité',ty:'text'},{k:'fiche',l:'Fiche n°',ty:'text',h:'Facultatif. Votre propre numérotation.'}]},
  {t:'Le détenteur de l’équipement',pre:()=>`<div class="note"><p>Le détenteur est celui qui a un <b>pouvoir réel sur le fonctionnement technique</b> de l’équipement. Ce n’est pas toujours le propriétaire.</p></div>`,fields:identite('dt_','Laissez vide pour un particulier.')},
  {t:'L’équipement',fields:[
   {k:'equip',l:'Identification de l’équipement',ty:'text',h:'Marque, modèle, n° de série, emplacement.'},
   {k:'fluide',l:'Dénomination du fluide',ty:'text',ph:'R-32'},
   {k:'fam',l:'Famille du fluide',ty:'radio',o:[['hfc','HFC ou PFC, seul ou en mélange'],['hfo','HFO'],['hcfc','HCFC']]},
   {k:'charge',l:'Charge totale (kg)',ty:'text',h:kg},
   {k:'teq',l:'Tonnage équivalent CO2 (tonnes)',ty:'text',h:'Exemple : 2,5'},
   {k:'perm',l:'L’équipement a-t-il un système permanent de détection de fuites ?',ty:'radio',o:YN}]},
  {t:'L’intervention',fields:[
   {k:'nat',l:'Nature de l’intervention (une ou plusieurs cases)',ty:'check',o:[['assemblage','Assemblage de l’équipement'],['service','Mise en service de l’équipement'],['modif','Modification de l’équipement'],['maintenance','Maintenance de l’équipement'],['ctrlp','Contrôle d’étanchéité périodique'],['ctrlnp','Contrôle d’étanchéité non périodique'],['demantel','Démantèlement'],['autre','Autre']]},
   {k:'natautre',l:'Précisez',ty:'text',if:()=>nat('autre')},
   {k:'ctrl',l:'Avez-vous contrôlé l’étanchéité pendant cette intervention ?',ty:'radio',o:YN,h:'Si oui, cochez aussi ci-dessus le contrôle périodique ou non périodique.',if:()=>!nat('ctrlp')&&!nat('ctrlnp')},
   {k:'detid',l:'Détecteur manuel de fuite : identification',ty:'text',if:controle},
   {k:'detle',l:'Détecteur manuel de fuite : contrôlé le',ty:'date',h:'Date de la dernière vérification du détecteur.',if:controle},
   {k:'fuite',l:'Avez-vous constaté une fuite ?',ty:'radio',o:YN,if:controle},
   ...[1,2,3].flatMap(i=>[{k:'f'+i,l:'Fuite n° '+i+' : où ?',ty:'text',h:i>1?'Laissez vide s’il n’y en a pas d’autre.':'Circuit et point concernés.',if:fuite},{k:'r'+i,l:'Fuite n° '+i+' : réparation',ty:'radio',o:[['faite','Réalisée'],['afaire','À faire']],if:fuite}])]},
  {t:'Le fluide manipulé',fields:[
   {k:'fl_c',l:'Avez-vous chargé du fluide dans l’équipement ?',ty:'radio',o:YN},
   {k:'qa',l:'A — Fluide vierge chargé (kg)',ty:'text',h:kg,if:charge},
   {k:'qb',l:'B — Fluide recyclé chargé (kg)',ty:'text',h:'Fluide récupéré puis réintroduit.',if:charge},
   {k:'qc',l:'C — Fluide régénéré chargé (kg)',ty:'text',if:charge},
   {k:'chg',l:'Dénomination du fluide chargé, s’il a changé',ty:'text',h:'Laissez vide si c’est le même fluide.',if:charge},
   {k:'fl_r',l:'Avez-vous récupéré du fluide ?',ty:'radio',o:YN},
   {k:'qd',l:'D — Fluide récupéré destiné au traitement (kg)',ty:'text',h:kg,if:recup},
   {k:'qe',l:'E — Fluide récupéré conservé pour réutilisation (kg)',ty:'text',if:recup},
   {k:'bsff',l:'N° du bordereau BSFF (Trackdéchets)',ty:'text',h:'Si vous le connaissez.',if:recup},
   {k:'cont',l:'Identification du ou des contenants',ty:'text',h:'Plusieurs bouteilles ? Mettez la suite dans les observations.',if:recup},
   {k:'adr',l:'Dénomination ADR/RID du fluide récupéré',ty:'radio',o:[['1078','Non inflammable — UN 1078, déchet gaz frigorifique NSA, 2.2 (C/E)'],['autreni','Non inflammable — autre fluide'],['3161','Inflammable — UN 3161, déchet gaz liquéfié inflammable NSA, 2.1 (B/D)'],['autrei','Inflammable — autre fluide']],if:recup},
   {k:'adrautre',l:'Précisez la dénomination',ty:'text',if:x=>recup()&&/^autre/.test(x.adr||'')},
   {k:'dest',l:'Installation prévue de destination du fluide récupéré',ty:'area',h:'Nom, SIRET et adresse.',if:recup}]},
  {t:'Observations et signataires',fields:[
   {k:'obs',l:'Observations',ty:'area',h:'Facultatif. 6 lignes au plus.'},
   {k:'le',l:'Date de l’intervention et de votre signature',ty:'date',def:()=>today,h:'Si l’intervention a eu lieu un autre jour, notez-le dans les observations.'},
   signataire('op_','opérateur'),signataire('dt_','détenteur')],
   post:()=>signaturesHTML('Signature de l’opérateur (vous)','Signature du détenteur (votre client)'),pads:PADS,recapRows:()=>signaturesRecap('Signature de l’opérateur','Signature du détenteur')},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],
 recapMore:i=>i===3&&frequence()?[['Fréquence minimale du contrôle périodique','Tous les '+frequence()+' mois']]:i===5?[charge()&&['Quantité chargée totale (A+B+C)',somme('qa','qb','qc')&&somme('qa','qb','qc')+' kg'],recup()&&['Quantité récupérée totale (D+E)',somme('qd','qe')&&somme('qd','qe')+' kg']].filter(r=>r&&r[1]):[],
 missing(){const d=A.d,m=[],vide=k=>!clean1(d[k]);
  for(const [p,n] of [['op_','opérateur'],['dt_','détenteur']]){if(['nom','adr','ville'].some(k=>vide(p+k)))m.push(n+' (nom et adresse)');if(vide(p+'cp'))m.push(n+' (code postal)');if((p==='op_'||!vide(p+'siret'))&&digits(d[p+'siret']).length!==14)m.push(n+' (SIRET à 14 chiffres)')}
  if(vide('capa'))m.push('n° d’attestation de capacité');if(vide('equip'))m.push('identification de l’équipement');if(vide('fluide'))m.push('fluide');if(!d.fam)m.push('famille du fluide');
  if([['charge',1],['qa',charge()],['qb',charge()],['qc',charge()],['qd',recup()],['qe',recup()]].some(([k,si])=>si&&!vide(k)&&isNaN(nb(d[k]))))m.push('quantités à écrire en chiffres, en kilos (350 g = 0,35)');if(!vide('teq')&&isNaN(nb(d.teq)))m.push('tonnage à écrire en chiffres (exemple : 2088,5)');
  if(!(nb(d.charge)>0))m.push('charge totale');if(!(nb(d.teq)>=0)&&d.fam!=='hcfc')m.push('tonnage équivalent CO2');if(!d.perm)m.push('système permanent de détection');
  if(!(d.nat||[]).length)m.push('nature de l’intervention');if(nat('autre')&&vide('natautre'))m.push('nature de l’intervention à préciser');
  if(!controle()&&!d.ctrl)m.push('contrôle d’étanchéité (fait ou non)');
  if(controle()){if(vide('detid')||!d.detle)m.push('détecteur de fuite (identification et date)');if(!d.fuite)m.push('fuite constatée ou non')}
  if(fuite()){if(vide('f1')&&vide('f2')&&vide('f3'))m.push('localisation de la fuite');if([1,2,3].some(i=>!vide('f'+i)&&!d['r'+i]))m.push('réparation de la fuite (réalisée ou à faire)')}
  if(!d.fl_c)m.push('fluide chargé ou non');if(charge()&&!somme('qa','qb','qc'))m.push('quantité chargée');
  if(!d.fl_r)m.push('fluide récupéré ou non');if(recup()&&!somme('qd','qe'))m.push('quantité récupérée');
  if(traite()){if(!d.adr)m.push('dénomination ADR/RID');if(vide('dest'))m.push('installation de destination')}
  if(recup()&&/^autre/.test(d.adr||'')&&vide('adrautre'))m.push('dénomination ADR/RID à préciser');
  if(vide('op_sign')||vide('op_qual'))m.push('signataire de l’opérateur (nom et qualité)');if(signer2()&&(vide('dt_sign')||vide('dt_qual')))m.push('signataire du détenteur (nom et qualité)');
  if(clean1(d.obs).length>OBSMAX||String(d.obs||'').split('\n').filter(l=>clean1(l)).length>6)m.push('observations trop longues ('+OBSMAX+' caractères et 6 lignes au plus)');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main.',
 mailHint:'mail du détenteur',
 reminders:()=>[...(repare()?[{t:'Réparation de fuite à vérifier',date:plusMois(A.d.le||today,1),desc:`Dernier jour pour vérifier la réparation, après au moins 24 heures de fonctionnement${clean1(A.d.equip)?' de l’équipement : '+clean1(A.d.equip):''}.`}]:[]),...(controle()&&frequence()&&!nat('demantel')?[{t:'Contrôle d’étanchéité à refaire',date:plusMois(A.d.le||today,frequence()),desc:`Dernier jour pour le prochain contrôle périodique${clean1(A.d.equip)?' de l’équipement : '+clean1(A.d.equip):''}. Fréquence minimale : tous les ${frequence()} mois, sauf équipement hermétiquement scellé dispensé de contrôle.`}]:[])],
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li>${A.d.sigat&&(A.d.sigbt||!signer2())?'La fiche est <b>signée au doigt</b>. Envoyez-la au détenteur ou imprimez-en 2 exemplaires.':'<b>Imprimez 2 exemplaires</b>'+(A.d.sigat||A.d.sigbt?`. Il manque la signature ${A.d.sigat?'du détenteur':'de l’opérateur'} : elle se fait <b>à la main</b>.`:' et signez-les <b>à la main</b>.')} ${signer2()?`Au-dessus de 3 kg de HCFC ou de 5 tonnes équivalent CO2 de HFC ou PFC, la fiche est signée <b>par l’opérateur et par le détenteur</b>. ${A.d.sigbt?'':'Le détenteur écrit lui-même la date de sa signature.'}`:'La signature du détenteur est obligatoire au-dessus de 3 kg de HCFC ou de 5 tonnes équivalent CO2 de HFC ou PFC.'}</li>
  <li>${signer2()?'Remettez l’<b>original au détenteur</b> et gardez l’autre exemplaire. Chacun conserve le sien <b>au moins 5 ans</b> après la signature.':'Remettez un exemplaire au détenteur et gardez l’autre.'}</li>
  <li>La fiche doit pouvoir être présentée à l’administration et aux opérateurs suivants.</li>
  ${fuite()?`<li><b>Fuite constatée :</b> remettez un <b>constat écrit</b> au détenteur.${A.d.fam==='hcfc'&&taille()>300||A.d.fam==='hfc'&&taille()>500?' Au-dessus de 300 kg de HCFC ou de 500 tonnes équivalent CO2 de HFC ou PFC, une <b>copie va au préfet</b> (à l’ASNR pour une installation nucléaire de base).':''}</li>`:''}
  ${repare()?'<li><b>Fuite réparée :</b> le détenteur doit faire vérifier la réparation après au moins <b>24 heures de fonctionnement</b> et au plus tard <b>un mois</b> après.</li>':''}
  ${(nat('service')||nat('modif'))&&!controle()&&(A.d.fam==='hfc'&&taille()>5||A.d.fam==='hcfc'&&taille()>2)?'<li><b>Contrôle d’étanchéité à faire :</b> au-dessus de 5 tonnes équivalent CO2 de HFC ou PFC, ou de 2 kg de HCFC, il est obligatoire à la mise en service et après une modification du circuit.</li>':''}
  ${aReparer()?'<li><b>Fuite non réparée sur-le-champ :</b> posez la <b>vignette rouge</b>. Des mesures doivent être prises <b>sous 4 jours ouvrés</b>. Sinon, l’équipement est arrêté et vidangé, sauf exception de sécurité.</li>':''}
  ${traite()?'<li><b>Fluide destiné au traitement :</b> créez aussi le <b>bordereau électronique BSFF</b> sur Trackdéchets. Cette fiche ne le remplace pas.</li>':''}</ul></div>`,
 fname:()=>{const n=fnPart(A.d.fiche||A.d.dt_nom);return `Fiche_intervention_fluides${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const d=A.d,e=clean1(d.equip);return {to:clean1(d.mailto),subj:`Fiche d’intervention fluides frigorigènes${e?' — '+e:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint la fiche d’intervention (Cerfa 15497*04) du ${fr(d.le||today)}${e?' sur l’équipement : '+e:''}.${d.sigat&&(d.sigbt||!signer2())?'':' Il reste à l’imprimer et à la signer à la main.'}\n\nCordialement,\n${clean1(d.op_nom)}`}},
 async build(){
  const d=A.d,o=await champs('cerfa_15497.pdf'),{form,font,enc,coche}=o,si=(c,n)=>{if(c)coche(n)};
  // Une ligne : la fin est coupée si le texte ne tient pas, même à la plus petite taille
  const set=(n,v,t=8)=>{const w=o.form.getTextField(n).acroField.getWidgets()[0].getRectangle().width-5;let s=o.enc(clean1(v));while(s.length>1&&o.font.widthOfTextAtSize(s,4.5)>w)s=s.slice(0,-1);o.set(n,s,t)};
  // Cadre de plusieurs lignes : la taille diminue jusqu'à ce que tout tienne ; au-delà, la fin est coupée
  const cadre=(n,lignes,size=8,min=5)=>{const f=form.getTextField(n),r=f.acroField.getWidgets()[0].getRectangle(),t=lignes.map(clean1).filter(Boolean).map(enc);if(!t.length)return;
   const plier=()=>t.flatMap(p=>{const l=[''];for(let m of p.split(' ')){const essai=(l[l.length-1]+' '+m).trim();if(font.widthOfTextAtSize(essai,size)<=r.width-8){l[l.length-1]=essai;continue}if(l[l.length-1])l.push('');while(m.length>1&&font.widthOfTextAtSize(m,size)>r.width-8){let i=m.length;while(i>1&&font.widthOfTextAtSize(m.slice(0,i),size)>r.width-8)i--;l[l.length-1]=m.slice(0,i);l.push('');m=m.slice(i)}l[l.length-1]=m}return l});
   const place=()=>Math.floor((r.height-4)/(size*1.12));while(size>min&&plier().length>place())size-=.25;
   f.enableMultiline();f.setText(plier().slice(0,Math.max(1,place())).join('\n'));f.setFontSize(size)};
  const bloc=p=>[d[p+'nom'],d[p+'adr'],[d[p+'cp'],d[p+'ville']].map(clean1).filter(Boolean).join(' '),clean1(d[p+'siret'])&&'SIRET : '+clean1(d[p+'siret'])];
  cadre('Fiche_no',[d.fiche],9);cadre('Operateur',bloc('op_'));cadre('Detenteur',bloc('dt_'),9);cadre('Attestation_no',[d.capa],9);
  cadre('Equipement_ID',[d.equip],9);set('Equipement_Fluide',clean1(d.fluide).replace(/^R[\s-]*(?=\d)/i,''),8);set('Equipement_Charge',qte(d.charge),8);set('Equipement_teqCO2',qte(d.teq),8);
  for(const [v,n] of [['assemblage','Assemblage'],['service','MiseService'],['modif','Modif'],['maintenance','Maintenance'],['ctrlp','CtrlPerio'],['ctrlnp','CtrlNonPerio'],['demantel','Demantel'],['autre','Autre']])si(nat(v),'Case_'+n);
  if(nat('autre'))set('Autre',d.natautre,8);
  if(controle()){set('Detecteur_ID',d.detid,9);if(d.detle){const [a,m,j]=d.detle.split('-');for(const [n,v] of [['Jour',j],['Mois',m],['Annee',a]]){form.getTextField('Controle_'+n).disableMultiline();set('Controle_'+n,v)}}}
  if(d.perm)o.choix('Bouton_Oui',d.perm==='oui'?'1':'2');
  const t=tranche();if(t){coche('Case_'+{hcfc:'HCFC_',hfc:'HFC_',hfo:'HFO_'}[d.fam]+SEUILS[d.fam][t-1]);if(frequence()&&!(d.perm==='oui'&&d.fam==='hcfc'))coche((d.perm==='oui'?'Case_Avec_':'Case_Sans_')+frequence()+'m')}
  if(controle()&&d.fuite)coche(fuite()?'Case_Fuite_Oui':'Case_Fuite_Non');
  if(fuite())for(const i of [1,2,3])if(clean1(d['f'+i])){cadre('Fuite_Loca_'+i,[d['f'+i]],9);if(d['r'+i])coche(`Case_Rep_Fuite${i}_${d['r'+i]==='faite'?'realisee':'AFaire'}`)}
  if(charge()){set('11_Quantite',somme('qa','qb','qc'),8);set('11_QA',qte(d.qa),8);set('11_QB',qte(d.qb),8);set('11_QC',qte(d.qc),8);set('11_Denom',d.chg,8)}
  if(recup()){set('11_QDE',somme('qd','qe'),8);set('11_QD',qte(d.qd),8);set('11_QE',qte(d.qe),8);set('11_BSFF',d.bsff,8);set('11_Contenant_ID',d.cont,8);
   if(d.adr)coche('Case_12_'+{1078:'UN1078',3161:'UN3161',autreni:'Autre140601',autrei:'Autre160504'}[d.adr]);
   if(d.adr==='autreni')set('Autre-FF-NON-inflammable',d.adrautre,7);if(d.adr==='autrei')set('Autre-FF-inflammable',d.adrautre,7);
   cadre('13_Instal',[String(d.dest||'').split('\n').map(clean1).filter(Boolean).join(', ')])}
  cadre('14_Observations',String(d.obs||'').split('\n'),8,6);
  for(const [p,n] of [['op_','Operateur'],['dt_','Detenteur']]){set(`Sign_${n}_Nom`,d[p+'sign'],8);set(`Sign_${n}_Qualite`,d[p+'qual'],8)}
  set('Sign_Operateur_Date',fr(d.le||today),8);if(d.sigbt)set('Sign_Detenteur_Date',fr(d.le||today),8);
  await signer(o,o.pages[0],'siga',190,41,145,28);await signer(o,o.pages[0],'sigb',408,41,143,28);
  // Dans ce PDF, l'image des champs vides n'a pas de type : sans lui, figer le formulaire laisse des erreurs dans le fichier
  const nom=PDFLib.PDFName.of;for(const f of form.getFields())for(const w of f.acroField.getWidgets()){const i=w.getAppearances()?.normal;if(i instanceof PDFLib.PDFStream)i.dict.set(nom('Subtype'),nom('Form'))}
  return o.finir('Fiche d’intervention fluides frigorigènes (Cerfa 15497*04)');
 }
});
}
/*FIN fluides*/
/*DOC clim*/
/* ================= Contrat d'assemblage et de mise en service d'un équipement préchargé (Cerfa 15498*02, sans champs) ================= */
{
const dist=()=>A.d.avecdist==='oui';
const lieu=(p,compl)=>[{k:p+'adr',l:'Adresse',ty:'text',h:'Numéro et voie. Exemple : « 12 bis rue de la République ».'},{row:[{k:p+'compl',l:compl,ty:'text',h:'Facultatif'},{k:p+'bp',l:'Lieu-dit ou boîte postale',ty:'text',h:'Facultatif'}]},
 {row:[{k:p+'cp',l:'Code postal',ty:'tel'},{k:p+'ville',l:'Commune',ty:'text'}]},{k:p+'pays',l:'Pays',ty:'text'}];
const contact=p=>({row:[{k:p+'tel',l:'Téléphone',ty:'tel'},{k:p+'mail',l:'Mail',ty:'email'}]});
const SIRET='14 chiffres. Entreprise sans SIRET (étrangère, par exemple) : indiquez son n° de TVA intracommunautaire.';
const siretFaux=v=>{const s=clean1(v).replace(/[\s.-]/g,'');return !s||/^\d+$/.test(s)&&s.length!==14};
add({id:'clim',t:'Contrat de pose d’une climatisation ou pompe à chaleur',s:'Cerfa 15498*02 — achat d’un équipement préchargé en fluide'},'Professionnels',
 'clim climatisation climatiseur split pac pompe chaleur precharge gaz fluide frigorigene installateur installation installer pose poser assemblage mise service contrat achat acheter magasin bricolage distributeur vendeur attestation capacite frigoriste cerfa 15498 02 pro professionnel',
 ['Contrat d’assemblage et de mise en service d’un équipement préchargé (Cerfa 15498*02)','https://entreprendre.service-public.gouv.fr/vosdroits/R43124','entreprendre.service-public.gouv.fr'],{
 key:'attest_clim_v1',title:'Contrat de pose climatisation',sub:'Cerfa 15498*02 — équipement préchargé en fluide',
 init:x=>{for(const p of ['a_','i_','v_'])if(x[p+'pays']==null)x[p+'pays']='France'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Vous achetez une climatisation ou une pompe à chaleur <b>déjà chargée en fluide frigorigène</b>, et sa pose demande un professionnel qui a une <b>attestation de capacité</b>. Le vendeur ne peut vous la céder que si vous lui montrez, <b>au moment de l’achat</b>, le contrat signé avec cet installateur. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 15498*02</b>.</p></div>
 <div class="note"><p><b>Préparez :</b></p><ul>
  <li>le <b>SIRET</b> de l’installateur et son <b>n° d’attestation de capacité</b>, à lui demander. Elle doit être valable le jour de la pose ;</li>
  <li>le <b>type d’appareil</b> et la <b>famille de fluide</b> (HFC ou PFC). Le R-32 et le R-410A sont des HFC. En cas de doute, demandez au vendeur.</li></ul></div>
 <div class="note warn"><p><b>Quand ne pas l’utiliser ?</b></p><ul>
  <li>L’acheteur est lui-même un distributeur d’équipements ou un opérateur qui a l’attestation de capacité.</li>
  <li>L’appareil fonctionne avec un fluide naturel, comme le propane (R-290).</li>
  <li>L’appareil a un circuit hermétique préchargé de <b>moins de 2 kg</b> de fluide et se met en service par un simple raccordement électrique, à l’eau ou à une gaine d’air.</li></ul></div>`,fields:[]},
  {t:'L’acquéreur (l’acheteur)',fields:[{k:'a_nom',l:'Nom',ty:'text',h:'Nom et prénom, ou nom de la société.'},...lieu('a_','Complément d’adresse'),{k:'a_ref',l:'Référence',ty:'text',h:'Facultatif. Champ libre, pour votre suivi.'}]},
  {t:'L’installateur',fields:[{k:'i_nom',l:'Raison sociale',ty:'text'},{k:'i_siret',l:'N° SIRET',ty:'text',h:SIRET},{k:'capa',l:'N° d’attestation de capacité',ty:'text'},...lieu('i_','Complément ou service'),{k:'i_pers',l:'Personne à contacter',ty:'text'},contact('i_'),{k:'i_ref',l:'Référence',ty:'text',h:'Facultatif. Champ libre, pour le suivi de l’installateur.'}]},
  {t:'Le vendeur (facultatif)',pre:()=>`<div class="note"><p>Cette partie sert surtout quand le vendeur vous vend aussi la pose et la confie à l’installateur : il reste alors votre seul interlocuteur.</p></div>`,
   fields:[{k:'avecdist',l:'Voulez-vous indiquer le vendeur (distributeur) ?',ty:'radio',o:YN},...[{k:'v_nom',l:'Raison sociale',ty:'text'},{k:'v_siret',l:'N° SIRET',ty:'text',h:SIRET},...lieu('v_','Complément ou service'),contact('v_')].map(f=>({...f,if:dist}))]},
  {t:'L’équipement et le contrat',fields:[
   {k:'type',l:'Type d’équipement',ty:'check',o:[['clim','Climatisation'],['pac','Pompe à chaleur']]},
   {k:'fluide',l:'Fluide frigorigène',ty:'radio',h:'R-32 et R-410A : cochez HFC.',o:[['hfc','HFC'],['pfc','PFC']]},
   {k:'valid',l:'Période de validité du contrat',ty:'text',h:'Exemple : « du 05/01/2027 au 30/06/2027 ».'},
   {k:'details',l:'Autres détails',ty:'text',h:'Facultatif. Exemple : marque et modèle, date prévue de la pose.'},
   {k:'a_sign',l:'Nom du signataire pour l’acquéreur',ty:'text'},{k:'i_sign',l:'Nom du signataire pour l’installateur',ty:'text'},{k:'v_sign',l:'Nom du signataire pour le vendeur',ty:'text',h:'Facultatif',if:dist}],
   post:()=>signaturesHTML('Signature de l’acquéreur (l’acheteur)','Signature de l’installateur'),pads:PADS,recapRows:()=>signaturesRecap('Signature de l’acquéreur','Signature de l’installateur')},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],vide=k=>!clean1(d[k]);
  for(const [p,n] of [['a_','acquéreur'],['i_','installateur'],...(dist()?[['v_','vendeur']]:[])]){if(['nom','adr','ville'].some(k=>vide(p+k)))m.push(n+' (nom et adresse)');if(vide(p+'cp'))m.push(n+' (code postal)');if(p!=='a_'&&siretFaux(d[p+'siret']))m.push(n+' (SIRET à 14 chiffres)')}
  if(vide('capa'))m.push('n° d’attestation de capacité');if(!(d.type||[]).length)m.push('type d’équipement');if(!d.fluide)m.push('fluide frigorigène');if(vide('valid'))m.push('période de validité');
  if(vide('a_sign')||vide('i_sign'))m.push('noms des signataires');if(['a_sign','i_sign',...(dist()?['v_sign']:[])].some(k=>clean1(d[k]).length>30))m.push('nom de signataire trop long (30 caractères) : à écrire à la main');if(clean1(d.details).length>150)m.push('autres détails à raccourcir (150 caractères au plus)');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces lignes à la main.',
 mailHint:'mail de l’installateur',
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Imprimez les 2 pages</b>, si possible recto verso : la deuxième contient les conditions du contrat. Prévoyez un exemplaire pour l’acheteur, un pour l’installateur et un pour le vendeur.</li>
  <li>${A.d.sigat&&A.d.sigbt?'L’acheteur et l’installateur ont <b>signé au doigt</b>. Si le vendeur demande une signature à la main, effacez-les à l’étape de signature, refaites le PDF et signez au stylo.':'L’<b>acheteur</b> et l’<b>installateur</b> signent'+(A.d.sigat||A.d.sigbt?`. Il manque la signature ${A.d.sigat?'de l’installateur':'de l’acheteur'} : elle se fait <b>à la main</b>.`:' <b>à la main</b>.')} La signature du vendeur est facultative.</li>
  <li>Remettez le contrat signé au <b>vendeur au moment de l’achat</b>. Sans lui, il ne peut pas vous céder l’équipement. Il en met une copie dans son registre.</li>
  <li>L’acheteur s’engage à faire poser et mettre en service l’équipement <b>par cet installateur</b>.</li>
  <li>Après la pose, l’installateur établit une <b>fiche d’intervention</b> (Cerfa 15497*04) s’il a manipulé du fluide. Elle est aussi dans l’appli.</li></ul></div>`,
 fname:()=>{const n=fnPart(A.d.a_nom);return `Contrat_mise_en_service_clim${n?'_'+n:''}_${today}.pdf`},
 mail(){const d=A.d;return {to:clean1(d.mailto),subj:'Contrat d’assemblage et de mise en service (Cerfa 15498*02)',
  body:`Bonjour,\n\nVeuillez trouver ci-joint le contrat d’assemblage et de mise en service d’un équipement préchargé (Cerfa 15498*02)${clean1(d.a_nom)&&clean1(d.i_nom)?' entre '+clean1(d.a_nom)+' et '+clean1(d.i_nom):''}. ${d.sigat&&d.sigbt?'Il est signé par l’acheteur et par l’installateur.':'Il reste à l’imprimer et à le signer à la main.'}\n\nCordialement,\n${clean1(d.a_nom)}`}},
 async build(){
  const d=A.d,{pdf,pages,stylo}=await ouvrir('cerfa_15498.pdf'),s=stylo([pages[0]]),ligne=(v,x,y,fin=548)=>s.txt(v,x,y+1,fin-x),court=(k,x)=>{if(clean1(d[k]).length<=30)s.txt(d[k],x,93.2,69,9)};
  // y : numéro et voie, lieu-dit, code postal et commune, pays ; dx : décalage des lignes « Voie » et « Commune »
  const adresse=(p,[yv,yb,yc,yp],dx)=>{const a=adr(d[p+'adr']),cp=clean1(d[p+'cp']).replace(/\s/g,''),fr5=/^\d{5}$/.test(cp);
   ligne([a.num,a.ext].filter(Boolean).join(' '),89,yv,142);ligne([a.voie,a.rest].filter(Boolean).join(' '),177.5+dx,yv);ligne(d[p+'bp'],109,yb);
   if(fr5)s.cases(cp,suite(104.7,7.97,5),yc+1);ligne([fr5?'':clean1(d[p+'cp']),clean1(d[p+'ville'])].filter(Boolean).join(' '),205+dx,yc);ligne(d[p+'pays'],72,yp)};
  ligne(d.a_nom,74,685.4);ligne(d.a_compl,155,658.1);adresse('a_',[671.5,644,630.1,616.2],0);ligne(d.a_ref,112,602.1);
  const pro=(p,h)=>{ligne(d[p+'nom'],115,562.3-h);ligne(d[p+'compl'],154,548.2-h);adresse(p,[534.3-h,520.4-h,506.4-h,492.4-h],2.5);ligne(d[p+'siret'],131,478.5-h)};
  pro('i_',0);ligne(d.capa,203,464.5);ligne(d.i_pers,148,450.6);ligne(d.i_tel,100,436.6,289);ligne(d.i_mail,88,422.6);ligne(d.i_ref,112,409.3);
  if(dist()){pro('v_',191.3);ligne(d.v_tel,100,270.4,289);ligne(d.v_mail,88,253.6);court('v_sign',482)}
  if(has('type','clim'))s.croix(155.2,217.7);if(has('type','pac'))s.croix(247.7,217.7);
  if(d.fluide)s.croix(d.fluide==='hfc'?155.2:249.1,203.5);
  ligne(d.valid,185,162.5);ligne(d.details,114,148.6);court('a_sign',134);court('i_sign',308);await signer({pdf},pages[0],'siga',92,58,115,28);await signer({pdf},pages[0],'sigb',266,58,115,28);
  pdf.setTitle('Contrat d’assemblage et de mise en service d’un équipement préchargé (Cerfa 15498*02)');
  return finish(pdf);
 }
});
}
/*FIN clim*/
/*DOC mandatcg*/
/* ================= Mandat pour les formalités d'immatriculation (Cerfa 13757*03, champs remplissables) ================= */
{
const societe=()=>A.d.type==='morale',phys=x=>x.type!=='morale';
const OP={occasion:'Changement de titulaire (véhicule d’occasion)',neuf:'Première immatriculation (véhicule neuf)',adresse:'Changement d’adresse',duplicata:'Duplicata du certificat d’immatriculation'};
const operation=()=>A.d.op==='autre'?clean1(A.d.opautre):OP[A.d.op]||'';
const mandant=()=>societe()?clean1(A.d.rs):[up(A.d.nom),up(A.d.usage),clean1(A.d.prenom)].filter(Boolean).join(' ');
add({id:'mandatcg',t:'Mandat pour la carte grise',s:'Cerfa 13757*03 — confier les démarches à un garage ou à un proche'},'Véhicule',
 'mandat mandater procuration carte grise certificat immatriculation immatriculer garage garagiste concessionnaire professionnel habilite proche voiture auto automobile moto scooter vehicule duplicata changement adresse titulaire cerfa 13757 03 ants',
 ['Mandat pour effectuer les formalités d’immatriculation (Cerfa 13757*03)',A.SP+'R1137','service-public.gouv.fr'],{
 key:'attest_mandatcg_v1',title:'Mandat pour la carte grise',sub:'Cerfa 13757*03 — formalités d’immatriculation',
 init:x=>{if(!x.type)x.type='phys';if(x.pays==null)x.pays='France'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Il permet de confier vos démarches de <b>carte grise</b> (certificat d’immatriculation) à un <b>professionnel de l’automobile habilité</b> ou à une <b>autre personne</b> de votre choix. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 13757*03</b>.</p></div>
 <div class="note"><p><b>Préparez :</b></p><ul>
  <li>le nom exact du garage ou de la personne, et son <b>SIRET</b> si c’est un professionnel ;</li>
  <li>la <b>marque</b> du véhicule, son <b>numéro VIN</b> (case E de la carte grise) et son immatriculation.</li></ul></div>
 <div class="note warn"><p><b>Quand ne pas l’utiliser ?</b> Si vous faites vous-même la demande en ligne sur <a href="https://ants.gouv.fr" target="_blank" rel="noopener">ants.gouv.fr</a>, ce mandat est inutile.</p></div>`,fields:[]},
  {t:'Vous, qui donnez le mandat',fields:[
   {k:'type',l:'Vous êtes…',ty:'radio',o:[['phys','Un particulier ou un entrepreneur individuel'],['morale','Une société, une association…']]},
   {row:[{k:'prenom',l:'Prénom',ty:'text'},{k:'nom',l:'Nom',ty:'text'}],if:phys},{k:'usage',l:'Nom d’usage',ty:'text',h:'Facultatif. Exemple : nom d’épouse ou d’époux.',if:phys},
   {k:'rs',l:'Raison sociale',ty:'text',if:societe},{k:'siret',l:'N° SIRET',ty:'tel',h:'14 chiffres. Laissez vide si vous n’en avez pas.'},
   {k:'adr',l:'Adresse',ty:'text',h:'Exemple : « 12 bis rue de la République ».'},{row:[{k:'cp',l:'Code postal',ty:'tel'},{k:'ville',l:'Commune',ty:'text'}]},{k:'pays',l:'Pays',ty:'text'}]},
  {t:'À qui donnez-vous le mandat ?',fields:[
   {k:'m_nom',l:'Nom et prénom, ou raison sociale',ty:'text',h:'Un professionnel doit être <b>habilité</b> pour l’immatriculation des véhicules : demandez-le-lui.'},
   {k:'m_siret',l:'N° SIRET',ty:'tel',h:'14 chiffres. Laissez vide pour un particulier.'}]},
  {t:'L’opération et le véhicule',fields:[
   {k:'op',l:'Démarche à faire',ty:'radio',o:[...Object.entries(OP),['autre','Autre']]},{k:'opautre',l:'Précisez',ty:'text',if:x=>x.op==='autre'},
   {k:'marque',l:'Marque du véhicule',ty:'text'},{k:'vin',l:'Numéro VIN',ty:'text',h:'Case E de la carte grise. Véhicule neuf : demandez-le au vendeur. 17 caractères en général.'},{k:'plaque',l:'Numéro d’immatriculation',ty:'text',ph:'AB-123-CD',h:'S’il en a déjà un.'}]},
  {t:'Déclaration et date',fields:[
   {k:'assur',l:'Assurance (à cocher après lecture)',ty:'check',o:[['oui','Je suis informé(e) que pour circuler avec ce véhicule je suis dans l’obligation de l’assurer préalablement']]},
   {k:'faita',l:'Fait à',ty:'text'},{k:'le',l:'Date de signature',ty:'date',def:()=>today},
   {k:'oppose',l:'Prospection commerciale',ty:'check',o:[['oui','Je m’oppose à la réutilisation de mes données personnelles à des fins de prospection commerciale']]}],
   post:()=>signesHTML([['siga','Votre signature']],societe()?'Ajoutez au stylo le nom et la qualité du signataire, et le cachet.':''),pads:PADS,recapRows:()=>signesRecap([['siga','Votre signature']])},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],vide=k=>!clean1(d[k]),siret=v=>digits(v).length===14;
  if(societe()?vide('rs'):vide('nom')||vide('prenom'))m.push('votre nom');if(societe()?!siret(d.siret):!vide('siret')&&!siret(d.siret))m.push('votre SIRET (14 chiffres)');
  if(vide('adr')||vide('ville'))m.push('votre adresse');if(vide('cp'))m.push('votre code postal');if(vide('m_nom'))m.push('nom de la personne ou du garage');if(!vide('m_siret')&&!siret(d.m_siret))m.push('SIRET du garage (14 chiffres)');
  if(!operation())m.push('démarche à faire');if(vide('marque'))m.push('marque');if(vide('vin'))m.push('numéro VIN');else if(clean1(d.vin).replace(/[\s-]/g,'').length!==17)m.push('numéro VIN à vérifier (17 caractères en général)');
  if(vide('plaque')&&d.op!=='neuf')m.push('immatriculation');if(!has('assur','oui'))m.push('information sur l’assurance à cocher');if(vide('faita'))m.push('fait à');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main.',
 mailHint:'mail du garage ou du proche',
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li>${auDoigt('siga')?'Votre mandat est <b>signé au doigt</b>. Si le garage ou l’administration refuse cette signature, effacez-la à l’étape de signature, refaites le PDF et signez-le au stylo.':'<b>Imprimez</b> le mandat et <b>signez-le à la main</b>.'}${societe()?' Sur le mandat imprimé, ajoutez au stylo le <b>nom et la qualité du signataire</b>, et le cachet de la société.':''}</li>
  <li>Remettez-le au garage ou à la personne choisie. <b>Demandez-lui</b> les autres pièces à fournir : elles dépendent de la démarche. Gardez une copie du mandat.</li>
  ${A.d.op==='occasion'?'<li>Véhicule d’occasion : la demande de carte grise à votre nom se fait dans le délai d’<b>un mois</b>.</li>':''}
  ${A.d.op==='adresse'?'<li>Changement d’adresse : la déclaration se fait dans le délai d’<b>un mois</b> après le déménagement.</li>':''}
  <li>Avant de rouler, <b>assurez le véhicule</b>.</li></ul></div>`,
 fname:()=>{const n=fnPart(A.d.plaque||(societe()?A.d.rs:A.d.nom));return `Mandat_immatriculation${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const d=A.d,v=[clean1(d.marque),up(d.plaque)].filter(Boolean).join(' ');return {to:clean1(d.mailto),subj:`Mandat pour la carte grise${v?' — '+v:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint le mandat (Cerfa 13757*03) pour les formalités d’immatriculation${v?' du véhicule '+v:''}. ${auDoigt('siga')?(societe()?'Il est signé ; il reste à ajouter le nom et la qualité du signataire, et le cachet de la société.':'Il est signé.'):'Je l’imprime et je le signe à la main avant de vous le remettre.'}\n\nCordialement,\n${societe()?clean1(d.rs):[clean1(d.prenom),up(d.nom)].filter(Boolean).join(' ')}`}},
 async build(){
  const d=A.d,o=await champs('cerfa_13757.pdf'),P=n=>`topmostSubform[0].Page1[0].${n}[0]`;
  // Une ligne : la fin est coupée si le texte ne tient pas, même à la plus petite taille
  const set=(n,v,t=9.5)=>{const w=o.form.getTextField(P(n)).acroField.getWidgets()[0].getRectangle().width-5;let s=o.enc(clean1(v));while(s.length>1&&o.font.widthOfTextAtSize(s,4.5)>w)s=s.slice(0,-1);o.set(P(n),s,t)};
  const a=adr(d.adr),cp=clean1(d.cp).replace(/\s/g,''),fr5=/^\d{5}$/.test(cp),[an,mo,jo]=(d.le||today).split('-');
  set('txt_IdentitéMandant',mandant());set('num_SIRETMandant',digits(d.siret));
  set('num_VoieAdresse',a.num);set('txt_ExtensionAdresse',a.ext);set('txt_TypeVoieAdresse',a.voie);set('txt_NomVoieAdresse',a.rest);
  if(fr5)set('num_CodePostalAdresse',cp);set('txt_CommuneAdresse',[fr5?'':clean1(d.cp),clean1(d.ville)].filter(Boolean).join(' '));set('txt_PaysAdresse',d.pays);
  set('txt_IdentitéMandataire',d.m_nom);set('num_SIRETMandataire',digits(d.m_siret));set('txt_NatureOpération',operation());
  set('txt_MarqueVéhicule',d.marque);set('txt_NumVinVéhicule',up(d.vin).replace(/[\s-]/g,''));set('txt_MarqueImmatriculation',up(d.plaque));
  // Attention : dans le PDF officiel, les noms de ces deux cases sont inversés par rapport à leur texte
  // Une case non cochée est retirée du formulaire : sinon un second cadre s'imprime par-dessus celui de la page
  for(const [k,n] of [['assur','ckb_OppositionUtilisationDonnées'],['oppose','ckb_ConfirmationInformation']])if(has(k,'oui'))o.coche(P(n));else{const c=o.form.getCheckBox(P(n));c.defaultUpdateAppearances();o.form.removeField(c)}
  set('txt_LieuDéclaration',d.faita);set('num_DateJourDéclaration',jo);set('num_DateMoisDéclaration',mo);set('num_DateAnnéeDéclaration',an);
  await signer(o,o.pages[0],'siga',443,135,115,48);
  return o.finir('Mandat pour effectuer les formalités d’immatriculation (Cerfa 13757*03)');
 }
});
}
/*FIN mandatcg*/
/*DOC doc*/
/* ================= Déclaration d'ouverture de chantier (Cerfa 13407*11) =================
   Les outils « doc… » servent aussi à la DAACT (13408*14), dont les parties 2 à 4 ont les mêmes champs : garder ce bloc AVANT le bloc daact. */
const docMorale=()=>A.d.type==='morale';
const docCompte=k=>+digits(A.d[k])||0;
const docLogts=()=>docCompte('nind')+docCompte('ncol');
const DOC_FIN=['flls','facc','fptz','faut'];
const docNumero=()=>{const s=up(A.d.numero).replace(/[^A-Z0-9]/g,'');return /^\d.{12}$/.test(s)?up(A.d.autor)+s:s};  // « PC » oublié devant les 13 caractères
const docNumeroOk=()=>new RegExp('^'+up(A.d.autor)+'[0-9A-Z]{13}$').test(docNumero());
const docAutor=o=>[{k:'autor',l:'Votre autorisation est…',ty:'radio',o},{k:'numero',l:'Numéro de l’autorisation',ty:'text',ph:'PC 013055 24 00123',h:'15 caractères. Il figure sur la décision de la mairie ou sur le récépissé de dépôt.'}];
const docDeclarant={t:'Le déclarant',pre:()=>`<div class="note"><p>Le déclarant est le <b>titulaire de l’autorisation</b>.</p></div>`,fields:(()=>{
 const mor=x=>x.type==='morale',phys=x=>!mor(x),chg=x=>x.change==='oui',fra=x=>chg(x)&&x.pays_ou!=='etranger',etr=x=>chg(x)&&x.pays_ou==='etranger';
 return [
  {k:'type',l:'C’est…',ty:'radio',o:[['phys','Un particulier'],['morale','Une société, une association…']]},
  {row:[{k:'prenom',l:'Prénom',ty:'text'},{k:'nom',l:'Nom',ty:'text'}],if:phys},
  {k:'rs',l:'Dénomination',ty:'text',if:mor},
  {k:'rs2',l:'Raison sociale',ty:'text',h:'Seulement si elle est différente de la dénomination.',if:mor},
  {row:[{k:'siret',l:'N° SIRET',ty:'tel',h:'14 chiffres'},{k:'forme',l:'Type de société',ty:'text',h:'SA, SCI…'}],if:mor},
  {row:[{k:'r_prenom',l:'Prénom du représentant',ty:'text'},{k:'r_nom',l:'Nom du représentant',ty:'text'}],if:mor},
  {k:'change',l:'Les coordonnées du titulaire ont-elles changé depuis l’autorisation ?',ty:'radio',o:YN,h:'Si non, le formulaire demande de ne pas les remplir.'},
  {k:'pays_ou',l:'La nouvelle adresse est…',ty:'radio',o:[['france','En France'],['etranger','À l’étranger']],if:chg},
  {k:'adr',l:'Numéro et voie',ty:'text',if:chg},
  {k:'lieudit',l:'Lieu-dit',ty:'text',h:'Facultatif.',if:chg},
  {row:[{k:'cp',l:'Code postal',ty:'tel'},{k:'ville',l:'Commune',ty:'text'}],if:fra},
  {row:[{k:'bp',l:'Boîte postale (BP)',ty:'tel',h:'Facultatif'},{k:'cedex',l:'Cedex',ty:'tel',h:'Facultatif. Le numéro seulement. Sans numéro, écrivez « Cedex » après la commune.'}],if:fra},
  {k:'eville',l:'Ville, avec son code postal',ty:'text',if:etr},
  {row:[{k:'pays',l:'Pays',ty:'text'},{k:'division',l:'Division territoriale',ty:'text',h:'Facultatif. État, province…'}],if:etr},
  {k:'mel',l:'Adresse mail',ty:'email',h:'Facultatif.',if:chg},
  {k:'accepte',l:'Réponses par voie électronique (facultatif)',ty:'check',o:[['oui','J’accepte de recevoir à l’adresse électronique communiquée les réponses de l’administration et notamment par lettre recommandée électronique ou par un autre procédé électronique équivalent les documents habituellement notifiés par lettre recommandée avec accusé de réception.']],if:chg}]})()};
const docTravaux=(fait,surface,accession)=>[  // fait : « commencés » ou « terminés »
 {k:'part',l:'La déclaration porte sur…',ty:'radio',o:[['tout','La totalité des travaux'],['tranche','Une tranche des travaux']]},
 {k:'precis',l:`Aménagements ou constructions ${fait==='terminés'?'achevés':fait}`,ty:'area',h:'En quelques mots.',if:x=>x.part==='tranche'},
 {k:'surface',l:surface+' (en m²)',ty:'text',h:'Mettez 0 si les travaux n’en créent pas.'},
 {k:'logt',l:`Des logements sont-ils ${fait} ?`,ty:'radio',o:YN,h:'Répondez non si vous agrandissez un logement sans en créer un nouveau.'},
 {row:[{k:'nind',l:'Logements individuels',ty:'tel',h:'Nombre'},{k:'ncol',l:'Logements collectifs',ty:'tel',h:'Nombre'}],if:x=>x.logt==='oui'},
 {row:[{k:'fptz',l:'Financés par un prêt à taux zéro',ty:'tel',h:'Nombre de logements'},{k:'faut',l:'Autres financements',ty:'tel',h:'Nombre de logements. Exemple : crédit bancaire classique ou argent personnel.'}],if:x=>x.logt==='oui'},
 {row:[{k:'flls',l:'Logement locatif social',ty:'tel',h:'Nombre de logements'},{k:'facc',l:accession+' (hors prêt à taux zéro)',ty:'tel',h:'Nombre de logements'}],if:x=>x.logt==='oui'}];
const docManque=()=>{const d=A.d,m=[],c=k=>!clean1(d[k]);
 if(!d.autor)m.push('type d’autorisation');if(c('numero'))m.push('numéro de l’autorisation');else if(d.autor&&!docNumeroOk())m.push(`numéro de l’autorisation à vérifier (15 caractères, commence par ${up(d.autor)})`);
 if(docMorale()){if(c('rs'))m.push('dénomination de la société');if(!digits(d.siret))m.push('n° SIRET');else if(digits(d.siret).length!==14)m.push('n° SIRET à vérifier (14 chiffres)');if(c('forme'))m.push('type de société');if(c('r_nom')||c('r_prenom'))m.push('représentant de la société')}
 else if(c('nom')||c('prenom'))m.push('nom et prénom du déclarant');
 if(!d.change)m.push('changement de coordonnées (oui ou non)');
 if(d.change==='oui'){const e=d.pays_ou==='etranger';if(c('adr')&&c('lieudit')||c(e?'eville':'ville'))m.push('nouvelle adresse');if(!e&&digits(d.cp).length!==5)m.push('code postal');if(e&&c('pays'))m.push('pays');
  if(!c('mel')&&!/^\S+@\S+$/.test(clean1(d.mel)))m.push('adresse mail à vérifier');if(has('accepte','oui')&&c('mel'))m.push('adresse mail (vous acceptez les réponses électroniques)')}
 if(!d.part)m.push('totalité ou tranche des travaux');if(d.part==='tranche'){if(c('precis'))m.push('description de la tranche');else if(clean1(d.precis).length>300)m.push('description de la tranche à raccourcir (300 caractères au plus)')}
 if(c('surface'))m.push('surface créée');if(!d.logt)m.push('logements (oui ou non)');
 if(d.logt==='oui'){const f=DOC_FIN.reduce((n,k)=>n+docCompte(k),0);if(!docLogts())m.push('nombre de logements');else if(!f)m.push('financement des logements');else if(f!==docLogts())m.push(`financement à vérifier (${f} pour ${docLogts()} logement${docLogts()>1?'s':''})`);if(docLogts()>999)m.push('nombre de logements à vérifier (999 au plus)')}
 if(c('faita'))m.push('fait à');return m};
/* Écrit les parties communes aux deux formulaires */
const docLibre=(c,n,v)=>{const f=c.form.getTextField(n);f.disableCombing();f.disableMultiline();f.setMaxLength();c.set(n,v)};  // sans limite de longueur : le texte rétrécit au lieu d'être coupé
const docEcrire=(c,precis)=>{const d=A.d,L=(n,v)=>docLibre(c,n,v);
 if(docMorale()){L('D2D_denomination',d.rs);L('D2R_raison',d.rs2);c.set('D2S_siret',digits(d.siret));L('D2J_type',d.forme);L('D2N_nom',up(d.r_nom));L('D2P_prenom',d.r_prenom)}
 else{L('D1N_nom',up(d.nom));L('D1P_prenom',d.prenom)}
 if(d.change==='oui'){const a=adr(d.adr),[m1,...m2]=clean1(d.mel).split('@');
  L('D3N_numero',[a.num,a.ext].filter(Boolean).join(' '));L('D3V_voie',[a.voie,a.rest].filter(Boolean).join(' '));L('D3W_lieudit',d.lieudit);
  if(d.pays_ou==='etranger'){L('D3L_localite',d.eville);L('D3P_pays',d.pays);L('D3D_division',d.division)}
  else{L('D3L_localite',d.ville);c.set('D3C_code',digits(d.cp));const bp=digits(d.bp);bp.length>3?L('D3B_boite',bp):c.set('D3B_boite',bp);c.set('D3X_cedex',digits(d.cedex))}
  L('D5GE1_email',m1);L('D5GE2_email',m2.join('@'));if(has('accepte','oui'))c.coche('D5A_acceptation')}
 if(d.part==='tout')c.coche('C9T_totaltravaux');
 if(d.part==='tranche'){c.coche('C9P_tranchetravaux');const f=c.form.getTextField(precis),t=clean1(d.precis).slice(0,300);f.setMaxLength();f.enableMultiline();c.set(precis,t,t.length>140?7:9)}
 L('W1SB1',String(d.surface||'').replace(/\s*m(²|2)\s*$/i,''));
 if(d.logt==='oui'){if(docLogts())c.set('C5ZA1_logements',docLogts());for(const [n,k] of [['C5ZA2_individuels','nind'],['C5ZA3_collectifs','ncol'],['C5ZC1_nombreLLS','flls'],['C5ZC2_nombreAS','facc'],['C5ZC3_nombrePTZ','fptz'],['C5ZC5_nombreautres','faut']])c.set(n,digits(d[k]))}
};
/* Retire, avant de figer, les deux champs cachés de l'en-tête (ils s'imprimeraient sur le logo) et les cases non cochées (la case vide est déjà imprimée) */
const docFinir=(c,titre)=>{c.form.updateFieldAppearances(c.font);for(const f of c.form.getFields())if(/^N1[FN]CA_/.test(f.getName())||(f instanceof PDFLib.PDFCheckBox&&!f.isChecked()))c.form.removeField(f);return c.finir(titre)};
const docDepot=papier=>`<li>Déposez la déclaration à la <b>mairie du lieu des travaux</b> : en ligne si votre commune le propose (voir le site de la mairie ou <a href="${A.SP}R52221" target="_blank" rel="noopener">l’assistance en ligne</a>), ou sur papier, ${papier}.</li>
  <li><b>À Paris</b>, le dépôt se fait <b>uniquement en ligne</b>, sur le <a href="${A.SP}R66455" target="_blank" rel="noopener">service de la Ville (Basu)</a>.</li>`;
const docSignataire=()=>docMorale()?(clean1(A.d.rs)||'…'):pName('');
add({id:'doc',t:'Déclarer l’ouverture d’un chantier',s:'Cerfa 13407*11 — début des travaux après un permis de construire ou d’aménager'},'Logement',
 'doc declaration ouverture chantier debut commencement commencer demarrage demarrer travaux permis construire amenager construction maison extension urbanisme mairie cerfa 13407 11',
 ['Déclaration d’ouverture de chantier (Cerfa 13407*11)',A.SP+'R1976','service-public.gouv.fr'],{
 key:'attest_doc_v1',title:'Déclaration d’ouverture de chantier',sub:'Cerfa 13407*11 — début des travaux',
 init:x=>{if(!x.type)x.type='phys';if(!x.pays_ou)x.pays_ou='france'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Vous avez un <b>permis de construire</b> ou un <b>permis d’aménager</b> et les travaux commencent : vous devez le déclarer à la mairie, <b>dès le début des travaux</b>. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 13407*11</b>. La démarche est gratuite.</p></div>
 <div class="note warn"><ul>
  <li><b>N’utilisez pas ce formulaire</b> pour des travaux autorisés par une <b>déclaration préalable</b> ou un <b>permis de démolir</b> : ils n’ont pas de déclaration d’ouverture de chantier.</li>
  <li>Le permis est valable <b>3 ans</b>, ou <b>5 ans</b> s’il a été délivré entre le 28 mai 2022 et le 28 mai 2024. Il ne l’est plus si les travaux n’ont pas commencé dans ce délai ou si, ce délai passé, ils s’arrêtent plus d’<b>1 an</b>.</li>
  <li><b>Préparez</b> le numéro du permis, la date de début des travaux, la surface créée et, si vous créez des logements, leur nombre et leur financement.</li></ul></div>`,fields:[]},
  {t:'Le permis',fields:docAutor([['pc','Un permis de construire'],['pa','Un permis d’aménager']])},
  docDeclarant,
  {t:'Le chantier',fields:[
   {k:'ouvert',l:'Chantier ouvert depuis le',ty:'date'},
   ...docTravaux('commencés','Surface créée','Accession aidée'),
   {k:'faita',l:'Fait à',ty:'text'},{k:'le',l:'Fait le',ty:'date',def:()=>today}],
   post:()=>signesHTML([['siga','Signature du déclarant']],'Permis à plusieurs noms : les autres signent au stylo.'),pads:PADS,recapRows:()=>signesRecap([['siga','Signature du déclarant']])},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const m=docManque(),o=A.d.ouvert;if(!o)m.push('date d’ouverture du chantier');else if(o>(A.d.le||today))m.push('date d’ouverture à vérifier (le chantier doit déjà être ouvert)');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main, sur chaque exemplaire.',
 mailHint:'votre mail, pour l’imprimer',
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li>${auDoigt('siga')?'Le formulaire est <b>signé au doigt</b>. Si la mairie refuse cette signature, effacez-la à l’étape de signature, refaites le PDF et signez-le au stylo.':`<b>Imprimez le formulaire et signez-le à la main</b>${docMorale()?' (le représentant de la société signe)':''}.`} <b>Dépôt sur papier</b> : 3 exemplaires, tous signés. <b>Dépôt en ligne</b> : ${auDoigt('siga')?'':'scannez le formulaire signé ou photographiez-le, puis '}suivez les indications du site de la mairie. Si le permis est à plusieurs noms, chacun signe${auDoigt('siga')?' : imprimez, faites signer les autres au stylo, puis scannez le tout pour un dépôt en ligne':''}. En signant, vous certifiez que les informations sont exactes.</li>
  ${docDepot('par <b>lettre recommandée avec avis de réception</b> ou <b>en main propre</b> contre un récépissé signé par la mairie')}
  <li>Le formulaire rappelle que vous devez avoir la preuve d’une <b>assurance dommages-ouvrage</b> à l’ouverture du chantier. À défaut, vous risquez des sanctions pénales, sauf si vous construisez pour vous-même ou votre proche famille.</li>
  <li><b>À la fin des travaux</b>, déposez en mairie la <b>déclaration d’achèvement et de conformité</b> (DAACT, Cerfa 13408).</li>
  <li>Le formulaire rappelle aussi la <b>déclaration aux impôts</b> : dans les <b>90 jours</b> après le moment où les locaux sont utilisables, même s’il reste des travaux.</li></ul></div>`,
 fname:()=>{const n=fnPart(docNumero());return `Ouverture_chantier${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const n=docNumero();return {to:clean1(A.d.mailto),subj:`Déclaration d’ouverture de chantier${n?' — '+n:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint la déclaration d’ouverture de chantier (Cerfa 13407*11)${n?` du permis n° ${n}`:''}.${auDoigt('siga')?' Elle est signée. Pour un dépôt sur papier, il faut trois exemplaires.':' Il reste à l’imprimer et à la signer à la main (en trois exemplaires pour un dépôt sur papier).'}\n\nCordialement,\n${docSignataire()}`}},
 async build(){
  const d=A.d,c=await champs('cerfa_13407.pdf');
  if(d.autor){c.coche(d.autor==='pa'?'J2P_PA':'J2Q_PC');c.set(d.autor==='pa'?'J2R_numPA':'J2A_numero',docNumero())}
  docEcrire(c,'C9E_preciscommence');
  c.set('C9B_ouverture',dmy(d.ouvert));docLibre(c,'E1L_lieu',d.faita);c.set('E1D_date',dmy(d.le||today));
  await signer(c,c.pages[1],'siga',327,241,158,40);
  return docFinir(c,'Déclaration d’ouverture de chantier (Cerfa 13407*11)');
 }
});
/*FIN doc*/
/*DOC daact*/
/* ================= Déclaration attestant l'achèvement et la conformité des travaux (Cerfa 13408*14) ================= */
const DAACT_PIECES=[['at1','P9AT2','Accessibilité (AT.1)'],['at2','P9AU2','Règles parasismiques (AT.2)'],['at21','P9AU3','Retrait-gonflement des sols argileux (AT2-1)'],['at3','P9AV1','Construction neuve : réglementation thermique, RT 2012 (AT.3)'],['at31','P9AV2','Performance énergétique et environnementale, RE 2020 (AT3-1)'],['at4','P9AX1','Bâtiment existant : prise en compte de la réglementation thermique (AT.4)'],['at5','P9AZ1','Acoustique (AT.5)']];
const daactArchi=()=>A.d.signe==='archi';
const daactSig=()=>daactArchi()?[['sigb','Signature de l’architecte']]:[['siga','Signature du titulaire']],daactSigne=()=>auDoigt(daactSig()[0][0]);
add({id:'daact',t:'Déclarer la fin des travaux (DAACT)',s:'Cerfa 13408*14 — achèvement et conformité, après un permis ou une déclaration préalable'},'Logement',
 'daact declaration attestant achevement conformite attestation fin finis termines acheves travaux chantier permis construire amenager declaration prealable dp urbanisme mairie maison extension piscine garage cerfa 13408 14',
 ['Déclaration attestant l’achèvement et la conformité des travaux (Cerfa 13408*14)',A.SP+'R1978','service-public.gouv.fr'],{
 key:'attest_daact_v1',title:'Déclarer la fin des travaux',sub:'Cerfa 13408*14 — achèvement et conformité (DAACT)',
 init:x=>{if(!x.type)x.type='phys';if(!x.pays_ou)x.pays_ou='france'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Vos travaux sont terminés. Après un <b>permis de construire</b>, un <b>permis d’aménager</b> ou une <b>déclaration préalable</b>, vous déclarez à la mairie qu’ils sont <b>achevés</b> et <b>conformes à l’autorisation</b>. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 13408*14</b>.</p></div>
 <div class="note warn"><ul>
  <li><b>N’utilisez pas ce formulaire</b> si le chantier n’est pas achevé. Si l’autorisation prévoit plusieurs tranches, faites une déclaration <b>par tranche</b> terminée.</li>
  <li>Si un <b>architecte</b> a dirigé les travaux, il peut faire la déclaration à votre place.</li>
  <li><b>Préparez</b> le numéro de l’autorisation, la date de fin des travaux, la surface de plancher créée et, si vous créez des logements, leur nombre et leur financement.</li>
  <li>Selon le projet, des <b>attestations</b> sont à joindre (accessibilité, énergie, risque sismique…) : rassemblez celles que vous avez.</li></ul></div>`,fields:[]},
  {t:'L’autorisation',fields:[...docAutor([['pc','Un permis de construire'],['pa','Un permis d’aménager'],['dp','Une déclaration préalable']]),
   {k:'voirie',l:'S’agit-il d’un aménagement pour lequel l’aménageur a été autorisé à différer les travaux de finition des voiries ?',ty:'radio',o:YN,if:x=>x.autor==='pa'},
   {k:'voirie_le',l:'Date de finition des voiries fixée au',ty:'date',if:x=>x.autor==='pa'&&x.voirie==='oui'}]},
  docDeclarant,
  {t:'Les travaux',fields:[
   {k:'acheve',l:'Chantier achevé le',ty:'date'},
   {k:'destin',l:'Changement de destination effectué le',ty:'date',h:'Seulement si l’usage du bâtiment change. Exemple : un commerce devenu logement.'},
   ...docTravaux('terminés','Surface de plancher créée','Accession sociale')]},
  {t:'Pièces jointes et signature',pre:()=>`<div class="note"><p>Cochez seulement les attestations que vous <b>joignez</b>. Elles ne sont demandées que pour certains projets : au besoin, posez la question à la mairie ou lisez <a href="${A.SP}F1997" target="_blank" rel="noopener">la fiche officielle</a>.</p></div>`,fields:[
   {k:'pieces',l:'Attestations jointes',ty:'check',o:DAACT_PIECES.map(([k,,l])=>[k,l])},
   {k:'at6',l:'Lotissement réalisé par tranches',ty:'check',o:[['oui','Justificatif de la garantie d’achèvement de la tranche suivante (AT.6)']],if:x=>x.autor==='pa'},
   {k:'signe',l:'Qui signe la déclaration ?',ty:'radio',o:[['titulaire','Le titulaire de l’autorisation'],['archi','L’architecte, qui a dirigé les travaux']]},
   {k:'faita',l:'Fait à',ty:'text'},{k:'le',l:'Fait le',ty:'date',def:()=>today}],
   post:()=>A.d.signe?signesHTML(daactSig(),daactArchi()?'':'Autorisation à plusieurs noms : les autres signent au stylo.'):'<p class="count">Choisissez d’abord qui signe la déclaration.</p>',pads:PADS,recapRows:()=>A.d.signe?signesRecap(daactSig()):[]},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=docManque(),fin=d.le||today;
  if(d.autor==='pa'&&!d.voirie)m.push('finition des voiries (oui ou non)');if(d.autor==='pa'&&d.voirie==='oui'&&!d.voirie_le)m.push('date de finition des voiries');
  if(!d.acheve&&!d.destin)m.push('date d’achèvement');if(d.acheve>fin||d.destin>fin)m.push('date d’achèvement à vérifier (les travaux doivent être terminés)');
  if(has('pieces','at3')&&has('pieces','at31'))m.push('attestations AT.3 et AT3-1 à vérifier (l’une ou l’autre)');if(!d.signe)m.push('qui signe');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main.',
 mailHint:'votre mail, pour l’imprimer',
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li>${daactSigne()?'Le formulaire est <b>signé au doigt</b>. Si la mairie refuse cette signature, effacez-la à l’étape de signature, refaites le PDF et signez-le au stylo.':`<b>Imprimez le formulaire</b>. ${daactArchi()?'L’<b>architecte</b> le signe <b>à la main</b>, dans le cadre de droite':`${docMorale()?'Le représentant de la société le signe':'Signez-le'} <b>à la main</b>, dans le cadre de gauche`}.`} Cette signature atteste que les travaux sont <b>achevés et conformes</b> à l’autorisation.${daactArchi()?'':` Si l’autorisation est à plusieurs noms, chacun signe${daactSigne()?' : imprimez, faites signer les autres au stylo, puis scannez le tout pour un dépôt en ligne':''}.`}${daactSigne()?'':' Pour un dépôt en ligne, scannez ou photographiez le formulaire signé.'}</li>
  <li>Joignez les <b>attestations</b> exigées pour votre projet. Gardez une copie de l’ensemble.</li>
  ${docDepot('par <b>lettre recommandée avec avis de réception</b> ou <b>déposée contre décharge</b>')}
  <li>La mairie a <b>3 mois</b> après réception pour contester la conformité. Ce délai est de <b>5 mois</b> dans certains cas : monument historique, site patrimonial remarquable, site classé, cœur de parc national, réserve naturelle, immeuble de grande hauteur, établissement recevant du public, secteur couvert par un plan de prévention des risques (avec des exceptions).</li>
  <li>Sans réponse dans ce délai, la conformité ne peut plus être contestée. Vous pouvez alors demander à la mairie une <b>attestation de non-contestation</b> : elle la délivre sous <b>15 jours</b>.</li>
  <li><b>Déclarez aussi les travaux aux impôts</b>, dans les <b>90 jours</b> après le moment où les locaux sont utilisables, sur <a href="https://www.impots.gouv.fr" target="_blank" rel="noopener">impots.gouv.fr</a>, rubrique « Biens immobiliers ». C’est obligatoire et séparé de cette déclaration.</li></ul></div>`,
 fname:()=>{const n=fnPart(docNumero());return `Fin_de_travaux_DAACT${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const n=docNumero();return {to:clean1(A.d.mailto),subj:`Déclaration d’achèvement des travaux (DAACT)${n?' — '+n:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint la déclaration attestant l’achèvement et la conformité des travaux (Cerfa 13408*14)${n?`, autorisation n° ${n}`:''}. ${daactSigne()?'Elle est signée.':'Il reste à l’imprimer et à la signer à la main.'}\n\nCordialement,\n${docSignataire()}`}},
 async build(){
  const d=A.d,c=await champs('cerfa_13408.pdf'),pa=d.autor==='pa';
  if(d.autor){const [b,n]={pc:['J2Q_PC','J2A_numero'],pa:['J2P_PA','J2R_numPA'],dp:['J2D_DP','J2E_numDP']}[d.autor];c.coche(b);c.set(n,docNumero())}
  if(pa&&d.voirie)c.coche(d.voirie==='oui'?'J2Y_oui':'J2N_non');if(pa&&d.voirie==='oui')c.set('J2C_date',dmy(d.voirie_le));
  docEcrire(c,'C9C_precisacheve');
  c.set('C9A_acheve',dmy(d.acheve));c.set('C9D_destination',dmy(d.destin));
  for(const [k,n] of DAACT_PIECES)if(has('pieces',k))c.coche(n);if(pa&&has('at6','oui'))c.coche('P9AY1');
  if(d.signe){docLibre(c,daactArchi()?'E4G_lieuarchi':'E1L_lieu',d.faita);c.set(daactArchi()?'E4D_datearcchi':'E1D_date',dmy(d.le||today))}
  if(d.signe)await signer(c,c.pages[1],daactSig()[0][0],daactArchi()?366:101,81,158,40);
  return docFinir(c,'Déclaration attestant l’achèvement et la conformité des travaux (Cerfa 13408*14)');
 }
});
/*FIN daact*/
/*DOC perte*/
/* ================= Perte de carte d'identité ou de passeport (Cerfa 14011*02) ================= */
{
const perteSig=()=>A.d.age==='mineur'?[['sigb','Signature du représentant légal']]:[['siga','Votre signature']],perteSigne=()=>auDoigt(perteSig()[0][0]);
const F='topmostSubform[0].Page1[0].',mineur=()=>A.d.age==='mineur',titre=t=>x=>(x.titres||[]).includes(t);
const naiss18=()=>{const n=A.d.naiss;return n?(+n.slice(0,4)+18)+n.slice(4)<=today:null};
const num=k=>up(A.d[k]).replace(/[^A-Z0-9]/g,'');
const titreChamps=(p,nom,e,h)=>[
 {k:p+'num',l:`N° ${nom}`,ty:'text',h:h+' Laissez vide si vous ne le connaissez pas.',if:titre(p)},
 {k:p+'le',l:`Délivré${e} le`,ty:'date',h:'Laissez vide si vous ne le savez pas.',if:titre(p)},
 {row:[{k:p+'par',l:`Délivré${e} par`,ty:'text',h:'Exemple : « Préfecture du Rhône ». Laissez vide si vous ne le savez pas.'},{k:p+'pays',l:'Pays de délivrance',ty:'text'}],if:titre(p)}];
add({id:'perte',t:'Déclarer la perte d’une carte d’identité ou d’un passeport',s:'Cerfa 14011*02 — à remettre à la mairie, à la police ou à la gendarmerie'},'Administrations',
 'j ai perdu perdue perte perdre egare egaree carte nationale identite cni passeport papiers piece titre vol vole declaration declarer refaire renouveler mairie police gendarmerie commissariat enfant mineur cerfa 14011 02',
 ['Déclaration de perte de carte d’identité ou de passeport (Cerfa 14011*02)',A.SP+'R13630','service-public.gouv.fr'],{
 key:'attest_perte_v1',title:'Perte de carte d’identité ou de passeport',sub:'Cerfa 14011*02 — déclaration de perte',
 init:x=>{for(const k of ['npays','pays','cnipays','passpays'])if(x[k]==null)x[k]='France'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Vous avez perdu une <b>carte d’identité</b> ou un <b>passeport</b> français. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 14011*02</b>.</p><ul>
  <li><b>Vous demandez un nouveau titre</b> : la déclaration se remet à la mairie, avec le dossier. Vous n’avez pas à aller à la police ni à la gendarmerie.</li>
  <li><b>Vous n’en demandez pas</b> : la déclaration se fait au commissariat ou à la gendarmerie.</li></ul></div>
 <div class="note warn"><ul>
  <li><b>En cas de vol</b>, n’utilisez pas ce formulaire : portez plainte au commissariat, à la gendarmerie ou en ligne.</li>
  <li><b>Cherchez bien avant de déclarer.</b> Le titre déclaré perdu devient <b>définitivement invalide</b>. Si vous le retrouvez, vous ne pourrez plus l’utiliser et devrez le remettre à une préfecture (à Paris, une mairie convient aussi).</li>
  <li><b>Préparez</b>, si vous l’avez, une copie du titre perdu : son numéro, sa date et son lieu de délivrance sont demandés.</li></ul></div>`,fields:[]},
  {t:'Le titre perdu',fields:[
   {k:'titres',l:'Qu’avez-vous perdu ?',ty:'check',o:[['cni','La carte d’identité'],['pass','Le passeport']]},
   ...titreChamps('cni','de la carte d’identité','e','12 chiffres, ou 9 caractères sur la carte au format carte bancaire.'),
   ...titreChamps('pass','du passeport','','9 caractères.')]},
  {t:'Le titulaire du titre',pre:()=>`<div class="note"><p>Le titre perdu est celui d’un enfant ? Indiquez <b>l’identité de l’enfant</b>. Son représentant légal signera.</p></div>`,fields:[
   {k:'age',l:'Le titulaire est…',ty:'radio',o:[['majeur','Une personne majeure'],['mineur','Une personne mineure']]},
   {k:'sexe',l:'Sexe',ty:'radio',o:[['F','Femme'],['H','Homme']]},
   {k:'nom',l:'Nom de famille',ty:'text',h:'Celui de l’acte de naissance.'},
   {k:'usage',l:'Nom d’usage',ty:'text',h:'Facultatif. Exemple : nom d’épouse ou d’époux.'},
   {k:'prenom',l:'Prénom(s)',ty:'text',h:'Dans l’ordre de l’état civil.'},
   {row:[{k:'naiss',l:'Date de naissance',ty:'date'},{k:'naisslieu',l:'Commune de naissance',ty:'text'}]},
   {row:[{k:'ncp',l:'Code postal de naissance',ty:'tel',h:'Vide si né(e) à l’étranger.'},{k:'npays',l:'Pays de naissance',ty:'text'}]},
   {k:'adr',l:'Adresse du domicile',ty:'text',h:'Exemple : « 12 bis rue de la République ».'},
   {row:[{k:'cp',l:'Code postal',ty:'tel',h:'À l’étranger, laissez vide et notez-le avec la commune.'},{k:'ville',l:'Commune',ty:'text'}]},
   {k:'pays',l:'Pays',ty:'text'}]},
  {t:'La perte',fields:[
   {row:[{k:'perdu',l:'Date de la perte',ty:'date'},{k:'lieu',l:'Lieu de la perte',ty:'text'}]},
   {k:'circ',l:'Circonstances détaillées',ty:'area',h:'Deux lignes au plus. Exemple : « Portefeuille tombé dans le bus, ligne 12 ».'},
   {k:'faita',l:'Fait à',ty:'text'},{k:'le',l:'Fait le',ty:'date',def:()=>today}],
   post:()=>signesHTML(perteSig()),pads:PADS,recapRows:()=>signesRecap(perteSig())},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],v=k=>!clean1(d[k]),t=d.titres||[];
  if(!t.length)m.push('titre perdu (carte d’identité ou passeport)');
  for(const [p,n,ok] of [['cni','carte d’identité',[9,12]],['pass','passeport',[9]]])if(t.includes(p)){const L=num(p+'num').length;
   if(!L)m.push(n+' : numéro, si vous le connaissez');else if(!ok.includes(L))m.push(`${n} : numéro à vérifier (${ok.join(' ou ')} caractères)`);
   if(!d[p+'le']||v(p+'par')||v(p+'pays'))m.push(n+' : date, autorité et pays de délivrance, si vous les connaissez')}
  if(!d.age)m.push('personne majeure ou mineure');else if(d.naiss&&naiss18()===mineur())m.push('âge à vérifier (la date de naissance ne correspond pas)');
  if(!d.sexe)m.push('sexe');if(v('nom')||v('prenom'))m.push('nom et prénom');if(!d.naiss||v('naisslieu')||v('npays'))m.push('naissance (date, commune, pays)');
  const fra=k=>up(d[k])==='FRANCE';if(fra('npays')&&digits(d.ncp).length!==5)m.push('code postal de naissance');
  if(v('adr')||v('ville')||v('pays'))m.push('adresse');if(fra('pays')&&digits(d.cp).length!==5)m.push('code postal');
  if(!d.perdu||v('lieu'))m.push('date et lieu de la perte');else if(d.perdu>(d.le||today))m.push('date de la perte à vérifier');
  if(v('circ'))m.push('circonstances de la perte');else if(clean1(d.circ).length>180)m.push('circonstances à raccourcir (180 caractères au plus)');if(v('faita'))m.push('fait à');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main.',
 mailHint:'votre mail, pour l’imprimer',
 recapAfter:()=>{const cni=has('titres','cni'),maj=!mineur();return `<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Imprimez le formulaire</b>. ${perteSigne()?'Il est <b>signé au doigt</b>. Si cette signature est refusée au guichet, effacez-la à l’étape de signature, refaites le PDF et signez-le au stylo.':`${maj?'Signez-le <b>à la main</b>':'Le <b>représentant légal</b> de l’enfant le signe <b>à la main</b>'}, en bas à droite.`} Laissez vide la partie réservée à l’administration.</li>
  <li><b>Pour refaire le titre</b> : remettez la déclaration avec votre dossier, dans n’importe quelle <b>mairie équipée</b> pour les cartes d’identité et les passeports. Beaucoup demandent un rendez-vous : <a href="${A.SP}R63715" target="_blank" rel="noopener">trouver un rendez-vous</a>. Une <a href="${A.SP}R62483" target="_blank" rel="noopener">pré-demande en ligne</a> est possible.</li>
  <li><b>Sinon</b> : portez-la au <b>commissariat</b> ou à la <b>gendarmerie</b>.</li>
  <li><b>À l’étranger</b> : pour refaire le titre, remettez la déclaration au <b>consulat</b> ou à l’<b>ambassade</b> de France, avec le dossier. Si vous n’en refaites pas, déclarez la perte à la police locale, puis au consulat ou à l’ambassade.</li>
  ${cni&&maj?`<li><b>Pour une nouvelle carte d’identité</b>, préparez aussi une photo de moins de 6 mois, un justificatif de domicile de moins de 1 an et un timbre fiscal de <b>25 €</b> (12,50 € en Guyane). Selon votre situation, il faut aussi un passeport, ou un acte de naissance et un justificatif de nationalité : voir <a href="${A.SP}F1344" target="_blank" rel="noopener">la liste officielle</a>.</li>
  <li>Comptez plusieurs semaines de fabrication, puis retirez la carte <b>dans les 3 mois</b> : après, elle est détruite.</li>`:''}
  ${cni&&maj&&!has('titres','pass')?'':`<li>Pour ${has('titres','pass')?'un nouveau passeport':'le nouveau titre'}${maj?'':' d’un enfant'}, vérifiez les pièces et le montant du timbre fiscal sur <a href="https://www.service-public.gouv.fr" target="_blank" rel="noopener">service-public.gouv.fr</a>.</li>`}
  <li>Cette déclaration <b>ne remplace pas une pièce d’identité</b>.</li>
  <li><b>Si vous retrouvez le titre</b>, ne l’utilisez plus : remettez-le à la préfecture de votre choix (à Paris, une mairie convient aussi).</li></ul></div>`},
 fname:()=>{const n=fnPart(A.d.nom);return `Declaration_perte${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){return {to:clean1(A.d.mailto),subj:'Déclaration de perte — '+([has('titres','cni')&&'carte d’identité',has('titres','pass')&&'passeport'].filter(Boolean).join(' et ')||'titre d’identité'),
  body:`Bonjour,\n\nVeuillez trouver ci-joint la déclaration de perte (Cerfa 14011*02)${pName('')?' de '+pName(''):''}. ${perteSigne()?'Elle est signée.':'Il reste à l’imprimer et à la signer à la main.'}\n\nCordialement,\n${mineur()?'':pName('')}`.trimEnd()}},
 async build(){
  const d=A.d,c=await champs('cerfa_14011.pdf'),S=(n,v)=>c.set(F+n,v),
   L=(n,v,size)=>{const f=c.form.getTextField(F+n);f.disableCombing();f.setMaxLength();c.set(F+n,up(v),size)},
   pays=(n,v)=>{const s=c.enc(up(v));if(!s)return;const f=c.form.getDropdown(F+n),w=f.acroField.getWidgets()[0].getRectangle().width-6;let z=9.5;while(z>4.5&&c.font.widthOfTextAtSize(s,z)>w)z-=.25;f.select(s);f.setFontSize(z)};
  const cp5=k=>/^\d{0,5}$/.test(clean1(d[k]).replace(/ /g,''));  // un code postal étranger ne tient pas dans les 5 cases : écrit avec la commune
  if(d.age)c.choix(F+'Groupe_de_boutons_radio[0]',mineur()?'1':'2');if(d.sexe)c.choix(F+'Gender[0]',d.sexe);
  L('FamilyName[0]',d.nom);L('Name[0]',d.usage);L('GivenName[0]',d.prenom);
  S('DateNaissance[0]',dmy(d.naiss));L('CityName[0]',d.naisslieu);S('Postcode[0]',cp5('ncp')?digits(d.ncp):'');pays('Pays[0]',d.npays);
  const a=adr(d.adr);L('BuildingNumber[0]',a.num);L('BlockName[0]',a.ext);L('RoadType[0]',a.voie);L('StreetName[0]',a.rest);
  S('Postcode2[0]',cp5('cp')?digits(d.cp):'');L('CityName2[0]',cp5('cp')?d.ville:clean1(d.cp)+' '+clean1(d.ville));pays('Pays2[0]',d.pays);
  // [case, numéro, date, titulaire (2 lignes), autorité, pays]
  for(const [p,b,n,le,l1,l2,par,py] of [['cni',0,'NoCarteID[0]',1,5,4,1,1],['pass',1,'NoPasseport[0]',0,3,2,0,0]])if(has('titres',p)){
   c.coche(F+`Case_à_cocher1[${b}]`);S(n,num(p+'num'));S(`DateNaissJJMMAAAA[${le}]`,dmy(d[p+'le']));L(`Nom1[${l1}]`,d.nom);L(`Nom1[${l2}]`,d.prenom);L(`Nom1[${par}]`,d[p+'par']);pays(`PaysNaissanceDemandeur[${py}]`,d[p+'pays'])}
  S('DateNaissJJMMAAAA[3]',dmy(d.perdu));L('Nom1[9]',d.lieu);
  // circonstances : deux lignes de largeurs différentes, même taille de texte
  let z=9.75,l1,l2;const large=s=>c.font.widthOfTextAtSize(c.enc(s),z);
  do{z-=.25;l2=up(d.circ).split(' ');l1='';while(l2.length&&large((l1+' '+l2[0]).trim())<=345)l1=(l1+' '+l2.shift()).trim();l2=l2.join(' ')}while(z>4.5&&large(l2)>462);
  L('Nom1[8]',l1,z);L('Nom1[7]',l2,z);
  L('Nom1[6]',d.faita);S('DateNaissJJMMAAAA[2]',dmy(d.le||today));
  c.form.updateFieldAppearances(c.font);for(const f of c.form.getFields())if(f instanceof PDFLib.PDFCheckBox&&!f.isChecked())c.form.removeField(f);  // la case vide est déjà imprimée
  await signer(c,c.pages[0],perteSig()[0][0],405,62,150,48);
  return c.finir('Déclaration de perte de carte d’identité ou de passeport (Cerfa 14011*02)');
 }
});
}
/*FIN perte*/
/*DOC listes*/
/* ================= S'inscrire sur les listes électorales (Cerfa 12669*02, citoyens français, sans signature) ================= */
const LE_VOTE='2027-03-05',LE_CAS='2027-04-01';  // présidentielle 2027 : dates affichées tant qu'elles ne sont pas passées
const leLien=(p,t)=>`<a href="${A.SP+p}" target="_blank" rel="noopener">${t}</a>`;
const leDates=()=>`<p>La mairie doit <b>recevoir</b> votre demande au plus tard le <b>6<sup>e</sup> vendredi avant le premier tour</b>.${today<=LE_VOTE?` Pour la présidentielle de 2027, c’est le <b>${fr(LE_VOTE)}</b> au plus tard.`:''}${today<=LE_CAS?` ${today<=LE_VOTE?'Quelques':'Pour la présidentielle de 2027, quelques'} cas particuliers ont jusqu’au ${fr(LE_CAS)} (18 ans depuis peu, déménagement pour le travail, départ à la retraite, nationalité française récente…), sur papier seulement et parfois avec un justificatif en plus : voyez la ${leLien('F34240','page officielle')}.`:''}</p>`;
const lePieces=`<li>la photocopie de votre <b>carte d’identité</b> (recto et verso) ou de votre <b>passeport</b> (la double page avec la photo), en cours de validité ou expiré depuis moins de 5 ans ;</li>
  <li>la photocopie d’un <b>justificatif de domicile de moins de 3 mois</b>, à vos nom et prénoms : par exemple une facture d’eau, d’électricité, de gaz ou de téléphone fixe, une attestation d’assurance habitation ou une quittance de loyer non manuscrite.</li>`;
const leAutre=x=>x.c_autre==='oui',leNeFr=()=>A.d.ne!=='etranger';
const leAdresse=(p,si)=>[{k:p+'adr',l:'Numéro et rue',ty:'text',ph:'12 bis rue de la République'},{k:p+'comp1',l:'Complément d’adresse',ty:'text',h:'Facultatif. Exemple : appartement, étage, bâtiment.'},{k:p+'comp2',l:'Autre complément',ty:'text',h:'Facultatif. Exemple : nom de la résidence.'},{k:p+'lieudit',l:'Lieu-dit ou commune déléguée',ty:'text',h:'Facultatif. Commune déléguée : l’ancienne commune, si la vôtre a fusionné.'},
 {row:[{k:p+'cp',l:'Code postal',ty:'text'},{k:p+'ville',l:'Commune',ty:'text'}]},{k:p+'pays',l:'Pays',ty:'text'}].map(f=>si?{...f,if:si}:f);
const leVoie=p=>{const a=adr(A.d[p+'adr']),l=a.ext.length>3,n=a.num.length>4;return {num:n?'':a.num,ext:l||n?'':a.ext,voie:[n&&a.num,(l||n)&&a.ext,a.voie,a.rest].filter(Boolean).join(' ')}};
/* « +33 6 12… » devient « 06 12… » : le formulaire n'a que 10 cases */
const leTel=()=>digits(A.d.tel).replace(/^(00)?33(?=0?\d{9}$)0?/,'0').replace(/^(00)?(?=(590|594|596|262|269)\d{9}$)\d{3}/,'0');
const leMail=()=>{const m=clean1(A.d.courriel).match(/^([^\s@]+)@([^\s@]+\.[^\s@]+)$/);return m?[m[1],m[2]]:null};
const leDep=v=>/^(\d{2,3}|2[AB])$/.test(up(v));
/* Réponses plus longues que les cases du formulaire : signalées, jamais coupées en silence */
const leLongs=()=>{const d=A.d,L=[];const t=(v,n,l)=>{if(up(v).length>n)L.push(`${l} à abréger (${n} cases)`)};
 t(d.nom,42,'nom de naissance');t(d.usage,38,'nom d’usage');t(d.prenom,40,'prénoms');t(d.neville,32,'commune de naissance');if(!leNeFr())t(d.nepays,32,'pays de naissance');t(d.commune,36,'commune d’inscription');const e=leMail();if(e&&(e[0].length>45||e[1].length>45))L.push('adresse mail trop longue pour la case');
 if(d.motif==='autre')t(d.lieu,110,'précédent lieu d’inscription');if(d.motif==='motif')t(d.motiftxt,110,'motif');
 for(const [p,n] of [['a_',''],['c_',' de contact']])if(p==='a_'||leAutre(d)){const a=leVoie(p);t(a.num,4,'numéro de rue'+n);t(a.voie,32,'rue'+n);t(d[p+'comp1'],41,'complément d’adresse'+n);t(d[p+'comp2'],41,'autre complément'+n);t(d[p+'lieudit'],37,'lieu-dit'+n);t(d[p+'cp'],6,'code postal'+n);t(d[p+'ville'],32,'commune de l’adresse'+n);t(d[p+'pays'],43,'pays de l’adresse'+n)}
 return L};
add({id:'listes',t:'S’inscrire sur les listes électorales',s:'Cerfa 12669*02 — pour voter, ou signaler un déménagement'},'Administrations',
 'liste electorale elections election voter vote bureau carte electeur electrice electoral inscription inscrire mairie presidentielle municipales legislatives demenagement demenager changement adresse citoyen francais cerfa 12669 02',
 ['Demande d’inscription sur les listes électorales (Cerfa 12669*02)',A.SP+'R16024','service-public.gouv.fr'],{
 key:'attest_listes_v1',title:'S’inscrire sur les listes électorales',sub:'Cerfa 12669*02 — citoyens français',
 init:x=>{if(!x.ne)x.ne='france';if(!x.a_pays)x.a_pays='France';if(!x.c_pays)x.c_pays='France';if(!x.c_autre)x.c_autre='non'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>Le plus simple : en ligne.</b> À partir de 18 ans, l’inscription se fait gratuitement sur le site officiel : ${leLien('R16396','s’inscrire en ligne')}.</p></div>
 <div class="note"><p><b>Vous préférez le papier ?</b> Il est toujours accepté. L’appli remplit pour vous le formulaire officiel <b>Cerfa n° 12669*02</b>. Vous le déposez ensuite à la mairie ou vous l’envoyez par courrier.</p></div>
 <div class="note warn"><p><b>La date à respecter</b></p>${leDates()}</div>
 <div class="note"><p><b>À joindre au formulaire :</b></p><ul>${lePieces}</ul></div>
 <div class="note"><p><b>Est-ce pour vous ?</b></p><ul>
  <li><b>Vous n’êtes pas sûr d’être inscrit ?</b> ${leLien('R51788','Vérifiez votre inscription')}.</li>
  <li><b>Vous venez d’avoir 18 ans ?</b> L’inscription est automatique pour un Français qui a fait son recensement citoyen à 16 ans, dans la commune de ce recensement. Si vous avez déménagé depuis, inscrivez-vous dans la nouvelle.</li>${today<=LE_CAS?'\n  <li><b>Vous avez 17 ans ?</b> Si vous avez 18 ans au plus tard le 10 avril 2027, vous pourrez voter aux deux tours de la présidentielle ; entre le 11 et le 24 avril, au second tour seulement. Avant vos 18 ans, l’inscription se fait sur papier.</li>':''}
  <li><b>Vous avez déménagé ?</b> Dans la même commune, signalez votre nouvelle adresse avec ce formulaire. Dans une autre commune, inscrivez-vous dans la nouvelle. À Paris, Lyon et Marseille, c’est l’arrondissement qui compte.</li>
  <li><b>Vous votez en Nouvelle-Calédonie ?</b> La démarche et les dates sont différentes : voyez service-public.nc.</li>
  <li><b>Vous êtes citoyen européen, sans la nationalité française ?</b> Il vous faut un autre formulaire (Cerfa 12670 ou 12671).</li></ul></div>`,fields:[]},
  {t:'Votre état civil',fields:[
   {k:'nom',l:'Nom de naissance',ty:'text',h:'Celui de votre acte de naissance.'},
   {k:'usage',l:'Nom d’usage',ty:'text',h:'Facultatif. Exemple : nom d’épouse ou d’époux.'},
   {k:'prenom',l:'Prénom(s)',ty:'text'},
   {k:'sexe',l:'Sexe',ty:'radio',o:[['F','Féminin'],['H','Masculin']]},
   {k:'naiss',l:'Date de naissance',ty:'date'},
   {k:'ne',l:'Vous êtes né(e)…',ty:'radio',o:[['france','En France'],['etranger','À l’étranger']]},
   {k:'neville',l:'Commune de naissance',ty:'text',h:'Pour Paris, Lyon et Marseille, ajoutez l’arrondissement.'},
   {k:'nedep',l:'Numéro du département (ou du territoire d’outre-mer) de naissance',ty:'text',h:'Exemple : 13, 2A ou 974.',if:x=>x.ne!=='etranger'},
   {k:'nepays',l:'Pays de naissance',ty:'text',if:x=>x.ne==='etranger'}]},
  {t:'Votre demande',fields:[
   {k:'commune',l:'Commune où vous voulez voter',ty:'text',h:'Paris, Lyon et Marseille : ajoutez l’arrondissement.'},
   {k:'dep',l:'Numéro du département (ou du territoire d’outre-mer) de cette commune',ty:'text',h:'Exemple : 13, 2A ou 974.'},
   {k:'motif',l:'Votre situation',ty:'radio',o:[['premiere','C’est ma première inscription'],['meme','J’ai déménagé dans la même commune (à Paris, Lyon ou Marseille : dans le même arrondissement)'],['autre','J’arrive d’une autre commune, d’un autre arrondissement (Paris, Lyon, Marseille) ou de l’étranger'],['motif','J’ai un autre motif']]},
   {k:'lieu',l:'Où étiez-vous inscrit(e) avant ?',ty:'text',h:'Commune et département, ou consulat et pays.',if:x=>x.motif==='autre'},
   {k:'motiftxt',l:'Quel est ce motif ?',ty:'text',h:'Exemple : vous payez des impôts locaux dans cette commune depuis au moins 2 ans.',if:x=>x.motif==='motif'}]},
  {t:'Votre adresse',pre:()=>`<div class="note"><p>Indiquez l’adresse qui vous permet de vous inscrire dans cette commune : en général, votre domicile. C’est celle du justificatif à joindre.</p></div>`,fields:leAdresse('a_')},
  {t:'Pour vous joindre',pre:()=>`<div class="note"><p>Le téléphone et le mail sont fortement recommandés : la mairie s’en sert si votre dossier est incomplet, et pour vous envoyer un accusé de réception.</p></div>`,fields:[
   {k:'tel',l:'Téléphone',ty:'tel',h:'10 chiffres.'},
   {k:'courriel',l:'Adresse mail',ty:'email'},
   {k:'c_autre',l:'Voulez-vous recevoir le courrier à une autre adresse ?',ty:'radio',o:YN},
   ...leAdresse('c_',leAutre)]},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],v=(k,l)=>{if(!clean1(d[k]))m.push(l)};
  v('nom','nom de naissance');v('prenom','prénom');v('sexe','sexe');if(!d.naiss)m.push('date de naissance');else if(d.naiss>(today.slice(0,4)-17)+today.slice(4)||d.naiss<'1900')m.push('date de naissance à vérifier (17 ans au moins)');
  v('neville','commune de naissance');if(!leNeFr())v('nepays','pays de naissance');else if(!leDep(d.nedep))m.push('numéro du département de naissance');
  v('commune','commune d’inscription');if(!leDep(d.dep))m.push('numéro du département d’inscription');
  v('motif','votre situation');if(d.motif==='autre')v('lieu','précédent lieu d’inscription');if(d.motif==='motif')v('motiftxt','motif de l’inscription');
  for(const [p,n] of [['a_','adresse'],['c_','adresse de contact']])if(p==='a_'||leAutre(d)){if(!clean1(d[p+'adr'])&&!clean1(d[p+'lieudit']))m.push(n+' (rue)');const cp=clean1(d[p+'cp']);if(!cp)m.push(n+' (code postal)');else if(up(d[p+'pays'])==='FRANCE'&&!/^\d{5}$/.test(cp.replace(/\s/g,'')))m.push(n+' (code postal à vérifier)');v(p+'ville',n+' (commune)');v(p+'pays',n+' (pays)')}
  if(!clean1(d.tel)&&!clean1(d.courriel))m.push('téléphone ou mail (fortement recommandé)');if(clean1(d.tel)&&leTel().length!==10)m.push('téléphone à vérifier (10 chiffres)');if(clean1(d.courriel)&&!leMail())m.push('adresse mail à vérifier');
  return m.concat(leLongs())},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main, en lettres majuscules.',
 mailLab:'Recevoir le PDF par mail',mailHint:'votre adresse mail',
 reminders:()=>today<=LE_VOTE?[{t:'Listes électorales : dernier jour pour s’inscrire',date:LE_VOTE,desc:'Présidentielle de 2027 : la mairie doit avoir reçu votre demande d’inscription au plus tard ce jour-là. Par courrier, prévoyez le temps d’acheminement.'}]:[],
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Imprimez le formulaire</b> (page 1). La page 2 est la notice officielle.</li>
  <li><b>Rien à signer</b> : ce formulaire n’a pas de case pour la signature.</li>
  <li>Joignez les deux pièces :<ul>${lePieces}</ul></li>
  <li>Vous habitez chez un parent ou un tiers, ou vous vivez à l’étranger ? D’autres justificatifs sont demandés : lisez la notice en page 2 ou appelez la mairie.</li>
  <li><b>Déposez le dossier à la mairie</b> ou envoyez-le-lui <b>par courrier</b>. Quelqu’un le dépose pour vous ? Donnez-lui aussi un mot signé de votre main qui l’y autorise.</li></ul>${leDates()}
  <p>Si la mairie ne vous confirme pas qu’elle a reçu votre dossier, appelez-la avant cette date. Ensuite, ${leLien('R51788','vérifiez votre inscription en ligne')}.</p></div>`,
 fname:()=>{const n=fnPart(A.d.nom);return `Inscription_listes_electorales${n?'_'+n:''}_${today}.pdf`},
 mail(){const d=A.d,c=clean1(d.commune);return {to:clean1(d.mailto),subj:'Inscription sur les listes électorales — formulaire à imprimer',
  body:`Bonjour,\n\nVeuillez trouver ci-joint la demande d’inscription sur les listes électorales (Cerfa 12669*02)${c?', commune : '+c:''}. Il reste à l’imprimer, à joindre les photocopies de la pièce d’identité et du justificatif de domicile, puis à déposer le tout à la mairie ou à l’envoyer par courrier.\n\nCordialement,\n${pName('')}`}},
 async build(){
  const d=A.d,f=await champs('cerfa_12669.pdf'),n=x=>`topmostSubform[0].Page1[0].${x}[0]`,set=(x,v)=>f.set(n(x),up(v)),I='infosPerso-identite-',S='maSituation-';
  set(I+'info-nomNaissance',d.nom);set(I+'info-nomUsage',d.usage);set(I+'info-prenoms-concat',d.prenom);if(d.sexe)f.choix(n(I+'info-sexe'),d.sexe);
  const [a,m,j]=(d.naiss||'--').split('-');set(I+'info-dateNaissanceTriple-jourNaissance',j);set(I+'info-dateNaissanceTriple-moisNaissance',m);set(I+'info-dateNaissanceTriple-anneeNaissance',a);
  set(I+'info-communeNaissance',d.neville);if(leNeFr()&&leDep(d.nedep))set(I+'codeDepartementNaissance',d.nedep);set(I+'info-paysNaissance',leNeFr()?(clean1(d.neville)?'France':''):d.nepays);
  set(S+'communeInscription-info-nomCommune',d.commune);set(S+'communeInscription-calcule-codeDepartement',leDep(d.dep)?d.dep:'');
  for(const [k,x] of [['premiere',S+'motifInscription'],['meme',S+'motifPrecision-meme'],['autre',S+'motifPrecision-nouvelle'],['motif','ckb_choix3']]){f.coche(n(x));if(d.motif!==k)f.form.removeField(f.form.getCheckBox(n(x)))}  // case vide retirée (pdf-lib l’encadrerait de noir) ; il ne sait la retirer que cochée
  if(d.motif==='autre')set(S+'commune-consulat',d.lieu);if(d.motif==='motif')set('txt_motif_choix3',d.motiftxt);
  for(const [p,x,s] of [['a_','infosPerso-adresseDomicile-','Dom'],['c_','infosPerso-adresseContact-','Con']])if(p==='a_'||leAutre(d)){const v=leVoie(p);
   set(x+'Num'+s,v.num);set(x+'extension'+s,v.ext);set(x+'LibVoie',v.voie);set(x+'Complement1',d[p+'comp1']);set(x+'Complement2',d[p+'comp2']);set(x+'LieuDit',d[p+'lieudit']);
   set(x+'CodePostal',/^[\d\s]+$/.test(d[p+'cp']||'')?digits(d[p+'cp']):d[p+'cp']);set(x+'Commune',d[p+'ville']);if(['adr','lieudit','ville'].some(k=>clean1(d[p+k])))set(x+'Pays',d[p+'pays'])}
  if(leTel().length===10)set('infosPerso-contact-tel-total',leTel());
  const e=leMail();if(e){set('infosPerso-contactPerso-info-mail1',e[0]);set('infosPerso-contactPerso-info-mail2',e[1])}
  return f.finir('Demande d’inscription sur les listes électorales (Cerfa 12669*02)');
 }
});
/*FIN listes*/
/*DOC injonction*/
/* ================= Injonction de payer (Cerfa 12948*06 : tribunal judiciaire ; 16040*01 : juge des contentieux de la protection) ================= */
{
const jcp=()=>['loyer','credit'].includes(A.d.nature),numero=()=>jcp()?'16040*01':'12948*06',copro=()=>A.d.nature==='copro';
const morale=p=>A.d[p+'type']==='morale',deux=()=>A.d.deux==='oui';
const nom=p=>morale(p)?clean1(A.d[p+'rs']):pName(p);
const interets=()=>['legal','contrat'].includes(A.d.interet);
const lignesTexte=v=>String(v||'').split('\n').map(clean1).filter(Boolean);
const euros=v=>{const s=clean1(v),t=s.replace(/[\s€]|euros?/gi,''),n=/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)?+t.replace(/\./g,'').replace(',','.'):+t.replace(',','.');return t&&isFinite(n)?n.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).replace(/\s/g,' ')+' €':s};
const personne=(p,vous)=>{const phys=x=>x[p+'type']==='phys',soc=x=>x[p+'type']==='morale',un=x=>phys(x)||soc(x),v=vous?'Votre':'Son';
 return [{k:p+'type',l:vous?'Vous êtes…':'C’est…',ty:'radio',o:[['phys','Une personne'],['morale','Une société, une association, un syndicat de copropriétaires…']]},
  {k:p+'civ',l:'Civilité',ty:'radio',o:[['mme','Madame'],['m','Monsieur']],if:phys},
  {row:[{k:p+'prenom',l:'Prénoms',ty:'text'},{k:p+'nom',l:'Nom de naissance',ty:'text'}],if:phys},
  {k:p+'usage',l:'Nom d’usage',ty:'text',h:'Facultatif. Exemple : nom d’épouse ou d’époux.',if:phys},
  ...(vous?[{row:[{k:p+'naiss',l:'Date de naissance',ty:'date'},{k:p+'naisslieu',l:'Lieu de naissance',ty:'text'}],if:phys},
   {row:[{k:p+'nat',l:'Nationalité',ty:'text'},{k:p+'prof',l:'Profession',ty:'text'}],if:phys}]:[]),
  {row:[{k:p+'forme',l:'Forme',ty:'text',h:'SARL, SCI, association…'},{k:p+'rs',l:'Dénomination',ty:'text'}],if:soc},
  {k:p+'repr',l:'Représentée par',ty:'text',h:'Nom et fonction du représentant légal. Exemple : « Mme Martin, gérante ».',if:soc},
  {k:p+'adr',l:v+' adresse',ty:'text',h:'Pour une société : le siège social.',if:un},
  {k:p+'compl',l:'Complément d’adresse',ty:'text',h:'Facultatif. Bâtiment, étage, appartement…',if:un},
  {row:[{k:p+'cp',l:'Code postal',ty:'tel'},{k:p+'ville',l:'Commune',ty:'text'}],if:un},
  {row:[{k:p+'pays',l:'Pays',ty:'text'},{k:p+'mail',l:'Adresse mail',ty:'email',h:'Facultatif'}],if:un},
  {k:p+'tel',l:'Téléphone',ty:'tel',h:'Facultatif',if:soc}]};
add({id:'injonction',t:'Injonction de payer',s:'Cerfa 12948*06 ou 16040*01 — réclamer une somme due devant le tribunal'},'Argent et banque',
 'injonction payer requete tribunal judiciaire juge contentieux protection dette impaye impayee facture loyer loyers charges copropriete credit consommation on doit argent reclamer recuperer recouvrement creance creancier debiteur rembourser pret ami somme due cerfa 12948 06 16040 01',
 ['Demande en injonction de payer (Cerfa 12948*06)',A.SP+'R1465','service-public.gouv.fr'],{
 key:'attest_injonction_v1',title:'Injonction de payer',sub:'Cerfa 12948*06 ou 16040*01',
 init:x=>{for(const p of ['a_','b_','c_'])if(x[p+'pays']==null)x[p+'pays']='France'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Une personne ou une société vous doit de l’argent et ne paie pas. Vous demandez au juge de lui <b>ordonner de payer</b>. La demande est gratuite et il n’y a pas d’audience, sauf si la personne conteste. L’appli choisit et remplit le bon formulaire officiel :</p><ul>
  <li><b>Cerfa n° 16040*01</b> pour les loyers d’un logement et le crédit à la consommation ;</li>
  <li><b>Cerfa n° 12948*06</b> pour les autres dettes non commerciales.</li></ul>
  <p>Page officielle du second formulaire : <a href="${A.SP}R31386" target="_blank" rel="noopener">Cerfa 16040*01</a>.</p></div>
 <div class="note warn"><p><b>N’utilisez pas ce document pour :</b></p><ul>
  <li>une dette commerciale entre professionnels : elle relève du tribunal de commerce, avec un autre formulaire ;</li>
  <li>la réparation d’un dommage (accident, dégât causé par un voisin…) : la dette doit venir d’un contrat, d’une facture, d’une reconnaissance de dette ou de charges de copropriété ;</li>
  <li>une pension alimentaire impayée ;</li>
  <li>un chèque sans provision.</li></ul></div>
 <div class="note"><p><b>La dette ne doit pas être contestable</b>, son montant doit être connu, la date de paiement doit être passée, et le délai pour agir en justice (la prescription) ne doit pas être dépassé. Il n’y a pas de montant maximum.</p>
  <p><b>Préparez :</b> l’adresse actuelle de la personne qui vous doit l’argent, le détail des sommes et les pièces qui prouvent la dette.</p></div>`,fields:[]},
  {t:'La dette',fields:[
   {k:'nature',l:'Que vous doit-on ?',ty:'radio',o:[['loyer','Des loyers, des charges ou un dépôt de garantie, pour un logement loué'],['credit','Les échéances d’un crédit à la consommation'],['copro','Des charges de copropriété'],['autre','Une autre somme, non commerciale : prêt à un proche, facture impayée par un particulier…']]}],
   post:()=>A.d.nature?`<div class="note"><p>L’appli remplira le <b>Cerfa n° ${numero()}</b>, adressé au <b>${jcp()?'juge des contentieux de la protection':'président du tribunal judiciaire'}</b>.</p></div>`:''},
  {t:'Vous, à qui l’argent est dû',fields:[...personne('a_',true),
   {k:'rep',l:'Une autre personne vous assiste-t-elle ou vous représente-t-elle ?',ty:'radio',o:YN,h:'Avocat, conjoint, partenaire de Pacs, parent, salarié… Sauf un avocat ou un commissaire de justice, elle doit joindre un pouvoir signé par vous.'},
   {row:[{k:'repprenom',l:'Son prénom',ty:'text'},{k:'repnom',l:'Son nom',ty:'text'}],if:x=>x.rep==='oui'}]},
  {t:'La personne qui vous doit l’argent',fields:personne('b_',false)},
  {t:'Une deuxième personne ?',fields:[
   {k:'deux',l:'Une deuxième personne vous doit-elle aussi cet argent ?',ty:'radio',o:YN,h:'Exemple : un couple de locataires. Au-delà de deux, donnez les mêmes renseignements sur une feuille jointe.'},
   ...personne('c_',false).map(f=>({...f,if:x=>x.deux==='oui'&&(!f.if||f.if(x))})),
   {k:'solid',l:'Solidarité',ty:'check',o:[['oui','Je demande la solidarité entre débiteurs (article 1313 du code civil) : chacun peut être tenu de payer toute la somme']],if:x=>x.deux==='oui'}]},
  {t:'Les sommes demandées',fields:[
   {k:'principal',l:'Somme principale (€)',ty:'text',h:'Ce qui vous est dû, sans les intérêts ni les frais.'},
   {row:[{k:'autre1',l:'Autre somme : laquelle ?',ty:'text',h:'Facultatif'},{k:'autre1m',l:'Montant (€)',ty:'text'}]},
   {k:'interet',l:'Demandez-vous des intérêts ?',ty:'radio',o:[['non','Non'],['legal','Oui, au taux légal'],['contrat','Oui, au taux prévu par le contrat']]},
   {k:'taux',l:'Taux du contrat',ty:'text',h:'Exemple : « 4 % par an ».',if:x=>x.interet==='contrat'},
   {row:[{k:'intdu',l:'Intérêts à compter du',ty:'date'},{k:'interetm',l:'Montant déjà calculé (€)',ty:'text',h:'Facultatif'}],if:x=>x.interet==='legal'||x.interet==='contrat'},
   {row:[{k:'penale',l:'Clause pénale (€)',ty:'text',h:'Pénalité prévue par le contrat. Facultatif.'},{k:'frais',l:'Frais accessoires (€)',ty:'text',h:'Facultatif'}]},
   {row:[{k:'autre2',l:'Autre somme : laquelle ?',ty:'text',h:'Facultatif'},{k:'autre2m',l:'Montant (€)',ty:'text'}]}]},
  {t:'Vos preuves et votre demande',fields:[
   {k:'fond',l:'D’où vient la dette ?',ty:'area',h:'En quelques lignes. Exemple : « Contrat de prêt signé le 3 mars 2025. Remboursement prévu le 3 mars 2026, jamais fait malgré une mise en demeure. »'},
   {k:'pieces',l:'Pièces jointes (une par ligne)',ty:'area',h:'Exemples : contrat ou bail, factures, reconnaissance de dette, décompte des sommes dues, mise en demeure. L’appli en fait la liste numérotée (« bordereau ») demandée avec le formulaire.'},
   {k:'renvoi',l:'Si la personne conteste',ty:'check',o:[['oui','Je demande que l’affaire soit aussitôt renvoyée devant le tribunal que j’estime compétent (article 1408 du code de procédure civile)']],h:'Facultatif.'},
   {k:'renvoia',l:'Quel tribunal ?',ty:'text',h:'Exemple : « le tribunal judiciaire de Lyon ».',if:x=>(x.renvoi||[]).includes('oui')},
   {k:'le',l:'Date de la demande',ty:'date',def:()=>today}],
   post:()=>signesHTML([['siga','Votre signature']],'Si une autre personne vous représente, c’est elle qui signe.'),pads:PADS,recapRows:()=>signesRecap([['siga','Votre signature']])},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],vide=k=>!clean1(d[k]);if(!d.nature)m.push('nature de la dette');
  const qui=(p,n)=>{if(!d[p+'type'])return m.push(n);
   if(morale(p)){if(vide(p+'rs'))m.push(n+' (dénomination)');if(vide(p+'forme'))m.push(n+' (forme de la société)');if(vide(p+'repr'))m.push(n+' (représentant)')}
   else{if(vide(p+'nom')||vide(p+'prenom'))m.push(n+' (nom et prénoms)');if(!d[p+'civ'])m.push(n+' (civilité)')}
   if(vide(p+'adr')||vide(p+'ville'))m.push(n+' (adresse)');if(vide(p+'cp'))m.push(n+' (code postal)')};
  qui('a_','votre identité');if(d.a_type==='phys'){if(!d.a_naiss||vide('a_naisslieu'))m.push('votre naissance');if(vide('a_nat'))m.push('votre nationalité');if(vide('a_prof'))m.push('votre profession')}
  if(d.rep==='oui'&&(vide('repnom')||vide('repprenom')))m.push('nom de la personne qui vous représente');
  qui('b_','débiteur');if(!d.deux)m.push('y a-t-il un deuxième débiteur');if(deux())qui('c_','deuxième débiteur');
  if(vide('principal')||/^0+,00 €$/.test(euros(d.principal)))m.push('somme principale');if(['principal','autre1m','penale','frais','autre2m',...(interets()?['interetm']:[])].some(k=>!vide(k)&&!/€$/.test(euros(d[k]))))m.push('montants à écrire en chiffres (exemple : 1250,50)');for(const n of ['1','2'])if(vide('autre'+n)!==vide('autre'+n+'m'))m.push('autre somme (nature et montant)');
  if(!d.interet)m.push('intérêts demandés ou non');if(interets()&&!d.intdu)m.push('date de départ des intérêts');if(d.interet==='contrat'&&vide('taux'))m.push('taux du contrat');
  if(vide('fond'))m.push('origine de la dette');if(vide('pieces'))m.push('pièces jointes');if(has('renvoi','oui')&&vide('renvoia'))m.push('tribunal de renvoi');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter à la main, sur les deux exemplaires.',
 mailHint:'votre mail, pour l’imprimer',
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Imprimez 2 exemplaires.</b> ${auDoigt('siga')?'Ils sont datés et <b>signés au doigt</b>. Si le tribunal demande une signature au stylo, effacez-la à l’étape de signature, refaites le PDF et signez-le à la main.':`Vérifiez la date et signez-les <b>à la main</b>${clean1(A.d.pieces)?', ainsi que la feuille jointe à la fin du PDF (liste des pièces)':''}.`} Laissez vide la page « Ordonnance » : elle est pour le juge.</li>
  <li>Joignez la <b>liste des pièces</b> et les pièces justificatives${A.d.rep==='oui'?', ainsi que le <b>pouvoir</b> de la personne qui vous représente (sauf avocat ou commissaire de justice)':''}.</li>
  <li>Déposez le tout à l’accueil du tribunal, ou envoyez-le par courrier : ${jcp()?'<b>tribunal de proximité</b> du domicile du débiteur, ou, s’il n’y en a pas, <b>tribunal judiciaire</b>':copro()?'<b>tribunal judiciaire du lieu de l’immeuble</b>':'<b>tribunal judiciaire</b> du domicile du débiteur'}${deux()&&!copro()?' (ou de l’un des deux)':''}.</li></ul></div>
 <div class="note"><p><b>La suite</b></p><ul>
  <li><b>Le juge refuse tout :</b> vous ne pouvez pas faire appel, mais vous pouvez engager un procès classique.</li>
  <li><b>Il accepte une partie seulement :</b> vous avez le choix. Soit cette somme vous convient : faites remettre l’ordonnance (voir ci-dessous), mais vous ne pourrez plus demander le reste. Soit vous voulez plus : ne la faites pas remettre et engagez un procès classique.</li>
  <li><b>Le juge accepte :</b> faites remettre l’ordonnance à chaque débiteur par un <b>commissaire de justice</b> (c’est payant), <b>dans les 3 mois de sa date</b>. Après, elle ne vaut plus rien. Certaines pages officielles indiquent encore 6 mois : c’est l’ancien délai, pour les ordonnances rendues avant le 1er septembre 2026.</li>
  <li>Le débiteur a en principe <b>1 mois</b> après cette remise pour contester (« opposition »). L’affaire passe alors devant le tribunal.${jcp()?' L’avocat n’est pas obligatoire.':' L’avocat est obligatoire au-dessus de 10 000 € : prenez-le dans les 15 jours qui suivent l’avis du greffe.'} <b>Venez à l’audience</b> ou faites-vous représenter : sinon, votre demande est considérée comme abandonnée.</li>
  <li><b>Sans opposition</b>, le commissaire de justice peut faire exécuter l’ordonnance, au plus tôt 2 mois après la remise. Un <b>certificat de non-opposition</b> du greffe n’est utile que pour une ordonnance rendue avant le 1er septembre 2026.</li></ul></div>
 ${[...(clean1(A.d.b_pays)?['b_']:[]),...(deux()&&clean1(A.d.c_pays)?['c_']:[])].some(p=>!/^france$/i.test(clean1(A.d[p+'pays'])))?'<div class="note warn"><p><b>Un débiteur habite à l’étranger :</b> une autre procédure peut s’appliquer. Renseignez-vous au tribunal avant d’envoyer ce formulaire.</p></div>':''}`,
 fname:()=>{const n=fnPart(nom('b_'));return `Injonction_de_payer${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const n=nom('b_');return {to:clean1(A.d.mailto),subj:`Demande en injonction de payer${n?' — '+n:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint la demande en injonction de payer (Cerfa ${numero()})${n?' concernant '+n:''}. Elle est à imprimer en 2 exemplaires${auDoigt('siga')?'':', à signer à la main'}, puis à déposer ou à envoyer au tribunal avec les pièces.\n\nCordialement,\n${nom('a_')}`}},
 async build(){
  const d=A.d,{pdf,font,enc,pages,stylo}=await ouvrir(jcp()?'cerfa_16040.pdf':'cerfa_12948.pdf'),[s1,s2,s3,s4]=pages.map(p=>stylo([p]));
  // texte découpé en lignes de largeur w
  const couper=(t,size,w)=>{const L=[];for(const par of lignesTexte(t)){let l='';for(let m of enc(par).split(' ')){if(font.widthOfTextAtSize((l+' '+m).trim(),size)<=w){l=(l+' '+m).trim();continue}
    if(l)L.push(l);while(font.widthOfTextAtSize(m,size)>w){let n=m.length;while(font.widthOfTextAtSize(m.slice(0,n),size)>w)n--;L.push(m.slice(0,n));m=m.slice(n)}l=m}L.push(l)}return L};
  const suites=[];  // réponses trop longues, reportées sur la feuille jointe
  const coche=(s,x,y)=>s.croix(x,y+3.8,3.2),date8=(s,v,x,y)=>s.cases(dmy(v),suite(x,14.7,8),y);
  const cpVille=(s,p,x,pas,y,xv,pays)=>{const cp=clean1(d[p+'cp']).replace(/\s/g,''),fr5=/^\d{5}$/.test(cp);if(fr5)s.cases(cp,suite(x,pas,5),y);s.txt([fr5?'':d[p+'cp'],d[p+'ville'],pays].filter(Boolean).join(' '),xv,y,536-xv)};
  const mail=(s,v,y,x1,w1,x2)=>{const [g,...r]=clean1(v).split('@');s.txt(g,x1,y,w1);s.txt(r.join('@'),x2,y,536-x2)};
  const identite=(s,p,y)=>{if(d[p+'civ'])coche(s,d[p+'civ']==='mme'?48.4:190,y);s.txt(up(d[p+'nom']),p==='a_'?263:255,y-20,p==='a_'?273:281);s.txt(up(d[p+'usage']),p==='a_'?336:328,y-40,p==='a_'?200:208)};
  const adresse=(s,p,y)=>{s.txt(d[p+'adr'],p==='a_'?124:115,y,p==='a_'?412:421);s.txt(d[p+'compl'],172,y-20,364);cpVille(s,p,112.9,14.7,y-40,265);s.txt(d[p+'pays'],76,y-60,460);
   if(p==='a_')mail(s,d.a_mail,y-80,190,204,411);else mail(s,d[p+'mail'],y-80,161,198,372)};
  const societe=(s,p,y)=>{s.txt(d[p+'forme'],297,y,239);s.txt(d[p+'rs'],124,y-20,412);s.txt(d[p+'repr'],138,y-40,398);s.txt([d[p+'adr'],d[p+'compl']].map(clean1).filter(Boolean).join(', '),173,y-60,363);
   const pays=clean1(d[p+'pays']);cpVille(s,p,112.6,14.15,y-80,251,/^france$/i.test(pays)?'':pays&&`(${pays})`);mail(s,d[p+'mail'],y-100,161,198,372);
   const t=digits(d[p+'tel']).replace(/^(0033|33)(?=\d{9}$)/,'0');if(t.length===10)s.cases(t,suite(164.6,14,10),y-120);else s.txt(d[p+'tel'],312,y-120,224)};
  // demandeur (sur le 16040, tout descend de 14 points après le lieu de naissance)
  const o=jcp()?14:0;
  if(morale('a_'))societe(s1,'a_',261.3-o);
  else if(d.a_type){identite(s1,'a_',561.3);s1.txt(d.a_prenom,123,501.3,413);date8(s1,d.a_naiss,173.5,481.3);s1.txt(d.a_naisslieu,171,461.4,365);s1.txt(d.a_nat,137,441.3-o,399);s1.txt(d.a_prof,136,421.3-o,400);adresse(s1,'a_',401.4-o)}
  if(d.rep==='oui'){s2.txt(up(d.repnom),98,677,438);s2.txt(d.repprenom,115,660.4,421)}
  if(morale('b_'))societe(s2,'b_',309);else if(d.b_type){identite(s2,'b_',529);s2.txt(d.b_prenom,119,469,417);adresse(s2,'b_',449)}
  if(deux()){if(morale('c_'))societe(s3,'c_',622.3);else if(d.c_type){identite(s2,'c_',89);s3.txt(d.c_prenom,119,782.2,417);adresse(s3,'c_',762.3)}
   if(has('solid','oui'))s3.croix(48.4,277.3,3.2)}
  if(has('renvoi','oui')){s3.croix(48.4,249.2,3.2);const L=couper(d.renvoia,9,258);if(L.length>1&&font.widthOfTextAtSize(L.slice(1).join(' '),7)>210){suites.push('Tribunal de renvoi demandé : '+clean1(d.renvoia));s3.txt('voir feuille jointe',278,231.8,258,9)}else{s3.txt(L.shift(),278,231.8,258,9);s3.txt(L.join(' '),43,217.8,210,9)}}
  // sommes ; un libellé trop long pour sa case passe sur la feuille jointe
  const libelle=(k,y)=>{const t=clean1(d[k]);if(font.widthOfTextAtSize(enc(t),7)<=100)return s4.txt(t,83,y,100);s4.txt('voir feuille jointe',83,y,100);suites.push(`Autre somme : ${t}${clean1(d[k+'m'])?', '+euros(d[k+'m']):''}`)};
  const somme=(v,y)=>s4.txt(euros(v),218,y,136);
  somme(d.principal,725.8);libelle('autre1',711.8);somme(d.autre1m,711.8);
  if(interets()){const c=d.interet==='contrat';s4.croix(48.4,c?616.5:672.5,3.2);if(c)s4.txt(d.taux,60,599.3,123);somme(d.interetm,c?599.3:669.2);s4.cases(dmy(d.intdu),[...suite(114.8,10.2,7),[186.3,200.6]],571.6,9)}
  somme(d.penale,528.8);somme(d.frais,514.8);libelle('autre2',500.8);somme(d.autre2m,500.8);s4.txt(fr(d.le||today),75,457.9,120);
  // fondement et pièces : dans le tableau si tout tient, sinon sur la feuille jointe
  const pieces=lignesTexte(d.pieces).map((x,i)=>`${i+1}. ${x}`),fond=lignesTexte(d.fond).join('\n'),renvoi=`Pièces jointes : voir la liste à la fin (${pieces.length}).`;
  const essais=[fond+(pieces.length?'\nPièces jointes :\n'+pieces.join('\n'):''),fond+'\n'+renvoi,'Fondement et pièces jointes : voir la feuille à la fin.'];
  let place,choix=0;for(;choix<3&&!place;choix++)for(let z=9;z>=7&&!place;z-=.5){const L=couper(essais[choix],z,154);if(L.length*z*1.2<=185)place={L,z}}
  place.L.forEach((l,i)=>s4.txt(l,390,739.5-i*place.z*1.2,156,place.z));
  if(pieces.length||suites.length||choix===3){
   const gras=await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);let pg,y=0;
   const ecrire=(t,f=font,z=10.5)=>{for(const l of couper(t,z,f===gras?430:490)){if(y<70){pg=pdf.addPage([595.28,841.89]);y=785}pg.drawText(l,{x:50,y,size:z,font:f});y-=z*1.45}};
   ecrire('Demande en injonction de payer : feuille jointe',gras,14);y-=6;ecrire('Demandeur : '+nom('a_'));ecrire((deux()?'Débiteurs : ':'Débiteur : ')+[nom('b_'),deux()&&nom('c_')].filter(Boolean).join(' ; '));
   if(suites.length){y-=12;suites.forEach(x=>ecrire(x))}
   if(choix===3){y-=12;ecrire('Fondement de la créance',gras,12);ecrire(fond)}
   if(pieces.length){y-=12;ecrire('Bordereau des pièces justificatives',gras,12);pieces.forEach(x=>ecrire(x))}
   y-=16;if(sigImg('siga')&&y<150){pg=pdf.addPage([595.28,841.89]);y=785}ecrire('Date : '+fr(d.le||today));ecrire('Signature :');if(sigImg('siga')){await signer({pdf},pg,'siga',50,y-45,170,50)}}
  await signer({pdf},pages[3],'siga',43,360,200,60);
  pdf.setTitle(`Demande en injonction de payer (Cerfa ${numero()})`);return finish(pdf);
 }
});
}
/*FIN injonction*/
/*DOC pacs*/
/* ================= Pacs : déclaration conjointe (Cerfa 15725*03) et, au choix, convention-type (Cerfa 15726*02) ================= */
{
const PACS_SIG=[['siga','Signature du premier partenaire'],['sigb','Signature du second partenaire']];
const type=()=>A.d.conv==='type',consulat=()=>A.d.ou==='consulat';
// une adresse « identique » renvoie à celle du premier partenaire
const src=p=>p!=='a_'&&A.d[p+'meme']==='oui'?'a_':p;
const adresseChamps=(p,si)=>[{k:p+'adr',l:'Adresse',ty:'text',if:si},{k:p+'compl',l:'Complément d’adresse',ty:'text',h:'Facultatif. Bâtiment, étage, appartement…',if:si},
 {row:[{k:p+'cp',l:'Code postal',ty:'tel'},{k:p+'ville',l:'Commune',ty:'text'}],if:si},{k:p+'pays',l:'Pays',ty:'text',if:si}];
const partenaire=p=>[{k:p+'civ',l:'Civilité',ty:'radio',o:[['mme','Madame'],['m','Monsieur']]},
 {row:[{k:p+'prenom',l:'Prénoms',ty:'text',h:'Tous, dans l’ordre de l’état civil'},{k:p+'nom',l:'Nom de naissance',ty:'text'}]},
 {k:p+'naiss',l:'Date de naissance',ty:'date'},{k:p+'naisslieu',l:'Lieu de naissance',ty:'text',h:'Commune, département et pays. Exemple : « Aubagne, Bouches-du-Rhône, France ».'},
 {k:p+'nat',l:'Nationalité(s)',ty:'text'},{k:p+'ofpra',l:'Réfugié, apatride ou bénéficiaire de la protection subsidiaire (Ofpra) ?',ty:'radio',o:YN},
 ...(p==='a_'?adresseChamps(p):[{k:'b_meme',l:'Le second partenaire habite-t-il déjà à la même adresse que le premier ?',ty:'radio',o:YN},...adresseChamps(p,x=>x.b_meme==='non')]),
 {row:[{k:p+'tel',l:'Téléphone',ty:'tel'},{k:p+'mail',l:'Adresse mail',ty:'email'}]}];
const parents=p=>[['pere','du père'],['mere','de la mère']].flatMap(([q,n])=>[
 {row:[{k:p+q+'prenom',l:'Prénoms '+n,ty:'text'},{k:p+q+'nom',l:'Nom de naissance '+n,ty:'text'}]},
 {row:[{k:p+q+'naiss',l:'Date de naissance '+n,ty:'date'},{k:p+q+'lieu',l:'Lieu de naissance '+n,ty:'text'}]},{k:p+q+'pays',l:'Pays de naissance '+n,ty:'text'}]);
const notePar=()=>`<div class="note"><p>Recopiez ce qui figure sur l’acte de naissance. Si un parent n’y figure pas, laissez ses lignes vides.</p></div>`;
add({id:'pacs',t:'Se pacser',s:'Cerfa 15725*03 et 15726*02 — déclaration et convention de Pacs'},'Famille, travail et voyages',
 'pacs pacser pacte civil solidarite declaration conjointe convention type couple partenaire partenaires union concubin concubinage mairie consulat residence commune indivision separation biens cerfa 15725 03 15726 02',
 ['Déclaration conjointe de Pacs (Cerfa 15725*03)',A.SP+'R48756','service-public.gouv.fr'],{
 key:'attest_pacs_v1',title:'Se pacser',sub:'Cerfa 15725*03 et 15726*02',
 init:x=>{for(const p of ['a_','b_','r_'])if(x[p+'pays']==null)x[p+'pays']='France'},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Pour vous pacser en mairie, ou au consulat si vous vivez à l’étranger, vous remettez une <b>déclaration conjointe</b> (Cerfa n° 15725*03) et une <b>convention</b>, le contrat qui organise votre vie commune. L’appli remplit la déclaration et, si vous le voulez, la <b>convention-type</b> officielle (<a href="${A.SP}R48755" target="_blank" rel="noopener">Cerfa n° 15726*02</a>).</p></div>
 <div class="note warn"><p><b>Pour vous pacser, vous devez tous les deux :</b></p><ul>
  <li>être majeurs ;</li><li>n’être ni mariés, ni déjà pacsés ;</li><li>ne pas être proches parents ou alliés : parent et enfant, frère et sœur, oncle ou tante et neveu ou nièce, beau-parent et enfant du conjoint… ;</li><li>avoir ou fixer une résidence commune.</li></ul>
  <p>À l’étranger, l’un de vous au moins doit être français. Une personne en curatelle ou en tutelle doit justifier de cette mesure et de l’assistance reçue.</p></div>
 <div class="note"><p><b>Préparez :</b> vos pièces d’identité et vos actes de naissance. Ils donnent aussi les renseignements demandés sur vos parents.</p>
  <p>Vous préférez passer par un <b>notaire</b> ? C’est possible, mais payant. Il s’occupe alors de tout : ce document ne vous sert pas.</p></div>`,fields:[]},
  {t:'Le premier partenaire',fields:partenaire('a_')},
  {t:'Les parents du premier partenaire',pre:notePar,fields:parents('a_')},
  {t:'Le second partenaire',fields:partenaire('b_')},
  {t:'Les parents du second partenaire',pre:notePar,fields:parents('b_')},
  {t:'Votre résidence commune',fields:[
   {k:'r_meme',l:'Est-ce l’adresse du premier partenaire ?',ty:'radio',o:YN},...adresseChamps('r_',x=>x.r_meme==='non'),
   {k:'ou',l:'Où allez-vous faire enregistrer le Pacs ?',ty:'radio',o:[['mairie','À la mairie de cette commune'],['consulat','Au consulat ou à l’ambassade de France : nous vivons à l’étranger']]},
   {k:'att',l:'Vous attestez tous les deux sur l’honneur (cochez ce qui est vrai)',ty:'check',o:[['parente','Qu’il n’existe entre nous aucun lien de parenté ou d’alliance qui empêcherait de conclure un Pacs'],['residence','Établir notre résidence commune à l’adresse ci-dessus']]}]},
  {t:'Votre convention',fields:[
   {k:'conv',l:'Quelle convention choisissez-vous ?',ty:'radio',o:[['type','La convention-type officielle : l’appli la remplit'],['propre','Une convention que nous rédigeons nous-mêmes']]},
   {k:'aide',l:'L’aide matérielle entre vous sera…',ty:'radio',o:[['prop','Proportionnelle aux moyens de chacun'],['fixe','D’un montant fixe par an']],if:x=>x.conv==='type'},
   {k:'montant',l:'Montant par an, en euros',ty:'text',if:x=>x.conv==='type'&&x.aide==='fixe'},
   {k:'biens',l:'Vos biens',ty:'radio',o:[['separation','Séparation des patrimoines : chacun reste propriétaire de ce qu’il achète'],['indivision','Indivision : ce que vous achèterez après le Pacs, ensemble ou séparément, sera à vous deux']],h:'La séparation est le régime prévu par la loi si vous ne choisissez rien. Le choix a des conséquences importantes : en cas de doute, demandez conseil à un notaire.',if:x=>x.conv==='type'},
   {k:'faita',l:'Fait à',ty:'text'},
   {k:'le',l:'Date de signature',ty:'date',def:()=>today}],
   pads:PADS,recapRows:()=>signesRecap(PACS_SIG),
   post:()=>(A.d.conv==='propre'?`<div class="note warn"><p>Votre convention doit contenir une phrase obligatoire : recopiez-la depuis la page <a href="${A.SP}F1618" target="_blank" rel="noopener">« Se pacser » de service-public.gouv.fr</a>. Un seul contrat suffit pour vous deux.</p></div>`:'')+signesHTML(PACS_SIG,type()?'Au doigt, votre signature est posée sur la déclaration <b>et sur la convention</b>. La mairie demande l’original de la convention : pour la signer au stylo, laissez les cadres vides et signez les deux documents à la main.':'Signez votre propre convention au stylo : la mairie demande l’original.')},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],vide=k=>!clean1(d[k]);
  const adresse=(p,n)=>{if(p!=='a_'&&!d[p+'meme'])return m.push(n);const q=src(p);if(q!==p)return;if(vide(p+'adr')||vide(p+'ville'))m.push(n);if(vide(p+'cp')&&(vide(p+'pays')||/^france$/i.test(clean1(d[p+'pays']))))m.push(n+' (code postal)')};
  for(const [p,n] of [['a_','premier partenaire'],['b_','second partenaire']]){
   if(!d[p+'civ'])m.push(n+' (civilité)');if(vide(p+'nom')||vide(p+'prenom'))m.push(n+' (nom et prénoms)');if(!d[p+'naiss']||vide(p+'naisslieu'))m.push(n+' (naissance)');
   else if(d[p+'naiss']>today.replace(/^\d+/,y=>y-18))m.push(n+' (doit être majeur)');
   if(vide(p+'nat'))m.push(n+' (nationalité)');if(!d[p+'ofpra'])m.push(n+' (Ofpra : oui ou non)');adresse(p,'adresse du '+n);
   for(const [q,r] of [['pere','père'],['mere','mère']]){const v=['nom','prenom','naiss','lieu','pays'].filter(k=>vide(p+q+k));if(v.length)m.push(`${r} du ${n}`+(v.length<5?' (renseignements incomplets)':''))}}
  adresse('r_','résidence commune');const pr=clean1(d[src('r_')+'pays']),enFr=/^(france|guadeloupe|martinique|guyane|(la )?r[ée]union|mayotte|saint|wallis|polyn|nouvelle)/i.test(pr);if(pr&&consulat()&&enFr)m.push('à vérifier : consulat choisi, mais résidence commune en France');if(pr&&d.ou==='mairie'&&!enFr)m.push('à vérifier : mairie choisie, mais résidence commune à l’étranger');
  if(!d.ou)m.push('mairie ou consulat');if(!has('att','parente'))m.push('attestation de non-parenté');if(!has('att','residence'))m.push('attestation de résidence commune');
  if(!d.conv)m.push('choix de la convention');if(type()){if(!d.aide)m.push('aide matérielle');if(d.aide==='fixe'&&!/^[\d\s.,]+(€|euros?)?$/i.test(clean1(d.montant)))m.push('montant de l’aide par an, en chiffres');if(!d.biens)m.push('régime des biens')}
  if(vide('faita'))m.push('fait à');return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces lignes à la main. Si un parent ne figure pas sur l’acte de naissance, laissez ses lignes vides.',
 mailHint:'mail de votre partenaire',
 recapAfter:()=>`<div class="note" style="margin-top:16px"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Relisez à deux</b> et imprimez. ${auDoigt('siga','sigb')?`La déclaration (page 4)${type()?' et la convention (sa dernière page) sont <b>signées au doigt</b>':' est <b>signée au doigt</b>. Signez aussi votre propre convention'}. Si la mairie demande des signatures au stylo, effacez les deux signatures à l’étape de signature, refaites le PDF et signez-le à la main.`:`${auDoigt('siga')||auDoigt('sigb')?`Il manque la signature du ${auDoigt('siga')?'second':'premier'} partenaire, <b>à la main</b>, sur la déclaration (page 4)${type()?' et sur la convention (sa dernière page)':'. Signez aussi tous les deux votre propre convention'}.`:`Signez <b>à la main</b>, tous les deux : la déclaration (page 4)${type()?' et la convention (sa dernière page)':' et votre propre convention'}.`}`} Ne remplissez pas les cadres de l’officier de l’état civil.</li>
  <li><b>Contactez ${consulat()?'le consulat ou l’ambassade':'la mairie'+(clean1(A.d[src('r_')+'ville'])?' de '+esc(clean1(A.d[src('r_')+'ville'])):'')}.</b> L’enregistrement se fait en général sur rendez-vous, et le dossier peut être demandé avant. Demandez aussi combien d’exemplaires apporter. C’est gratuit.</li>
  <li><b>Venez ensemble</b> : votre présence à tous les deux est obligatoire.${consulat()?'':' En cas d’empêchement grave, l’officier de l’état civil peut se déplacer.'}</li></ul></div>
 <div class="note"><p><b>À joindre, pour chacun de vous :</b></p><ul>
  <li>une <b>pièce d’identité</b> en cours de validité : l’original et une photocopie ;</li>
  <li>un <b>extrait d’acte de naissance avec filiation</b>, assez récent <b>le jour de l’enregistrement</b> :<ul><li>acte français, même si vous êtes né à l’étranger (Service central d’état civil) : moins de 3 mois${consulat()?'':'. Né en France, il est inutile si la mairie peut le consulter elle-même'} ;</li><li>réfugié, apatride ou protection subsidiaire : certificat de l’Ofpra de moins de 3 mois ;</li><li>acte établi par un autre pays : 6 mois au plus, souvent avec une traduction ;</li></ul></li>
  <li>si l’un de vous est <b>étranger</b> : d’autres pièces, comme le certificat de coutume ou, s’il est né à l’étranger, un certificat de non-Pacs de moins de 3 mois. La liste est sur la page <a href="${A.SP}F1618" target="_blank" rel="noopener">« Se pacser »</a>.</li></ul></div>
 <div class="note"><p><b>La suite</b></p><ul>
  <li>Le Pacs prend effet entre vous <b>le jour de son enregistrement</b>. Il est ensuite mentionné en marge de vos actes de naissance.</li>
  <li><b>Gardez bien la convention</b> : elle vous est rendue et l’administration n’en conserve pas de copie.</li>
  <li>Le Pacs entraîne en principe une imposition commune. Il ne fait pas hériter : pour cela, il faut un testament.</li></ul></div>`,
 fname:()=>{const n=fnPart([A.d.a_nom,A.d.b_nom].map(clean1).filter(Boolean).join(' '));return `Pacs${n?'_'+n:''}_${A.d.le||today}.pdf`},
 mail(){const c=[pName('a_'),pName('b_')].filter(Boolean).join(' et ');return {to:clean1(A.d.mailto),subj:`Dossier de Pacs${c?' — '+c:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint la déclaration conjointe de Pacs (Cerfa 15725*03)${type()?' et la convention-type (Cerfa 15726*02)':''}${c?' de '+c:''}. ${auDoigt('siga','sigb')?(type()?'Les deux documents sont signés.':'Elle est signée.'):auDoigt('siga')||auDoigt('sigb')?`Il manque la signature du ${auDoigt('siga')?'second':'premier'} partenaire, à la main, après impression.`:'Il reste à imprimer le PDF et à le signer à la main, tous les deux.'}\n\nCordialement,\n${pName('a_')}`}},
 async build(){
  const d=A.d,{pdf,font,enc,pages,stylo}=await ouvrir('cerfa_15725.pdf'),[s1,s2,s3,s4]=pages.map(p=>stylo([p]));
  const date8=(s,v,x,y)=>s.cases(dmy(v),suite(x,14.7,8),y);
  const adresse=(s,p,y,xcp)=>{const q=src(p),cp=clean1(d[q+'cp']).replace(/\s/g,''),fr5=/^\d{5}$/.test(cp);
   s.txt(d[q+'adr'],124,y,412);s.txt(d[q+'compl'],171,y-20,365);if(fr5)s.cases(cp,suite(xcp,14.7,5),y-40);s.txt([fr5?'':d[q+'cp'],d[q+'ville']].filter(Boolean).join(' '),266,y-40,270);s.txt(d[q+'pays'],77,y-60,459)};
  const identite=(s,p,y)=>{if(d[p+'civ'])s.croix(d[p+'civ']==='mme'?48.4:190,y+3.8,3.2);s.txt(up(d[p+'nom']),263,y-19.9,273);s.txt(d[p+'prenom'],122,y-40,414);date8(s,d[p+'naiss'],199.4,y-60);
   s.txt(d[p+'naisslieu'],54,y-79.9,482);s.txt(d[p+'nat'],190,y-100,346);if(d[p+'ofpra'])s.croix(d[p+'ofpra']==='oui'?316.9:362.5,y-129.9,3.6)};
  const contact=(s,p,y,x)=>{s.txt(d[p+'mail'],x,y,536-x);const t=digits(d[p+'tel']).replace(/^(0033|33)(?=\d{9}$)/,'0');if(t.length===10)s.cases(t,suite(164.3,13.53,10),y-20);else s.txt(d[p+'tel'],310,y-20,226)};
  // parent : le bloc du père du second partenaire passe d'une page à l'autre (lieu et pays en haut de la page 3)
  const parent=(k,m,s,y,t=s,z=y-60)=>{s.txt(up(d[k+'nom']),m?291:276,y,m?245:260);s.txt(d[k+'prenom'],m?155:140,y-20,m?381:396);date8(s,d[k+'naiss'],m?235.5:220.4,y-40);t.txt(d[k+'lieu'],54,z,482);t.txt(d[k+'pays'],77,z-20,459)};
  identite(s1,'a_',256.3);adresse(s1,'a_',102.3,112.9);contact(s2,'a_',782.4,167);parent('a_pere',0,s2,702.3);parent('a_mere',1,s2,602.2);
  identite(s2,'b_',413.6);adresse(s2,'b_',259.6,113.7);contact(s2,'b_',179.6,162);parent('b_pere',0,s2,99.7,s3,782.2);parent('b_mere',1,s3,742.3);
  if(has('att','parente'))s3.croix(48.4,362,3.2);if(has('att','residence'))s3.croix(48.4,328,3.2);adresse(s3,'r_',284.2,113.7);
  if(d.conv==='type')s3.croix(48.4,68.9,3.2);if(d.conv==='propre')s4.croix(48.4,772.1,3.2);
  await signer({pdf},pages[3],'siga',43,480,220,70);await signer({pdf},pages[3],'sigb',326,480,215,70);
  s4.txt(d.faita,84,606.5,204);s4.cases(dmy(d.le||today),suite(309.8,12.2,8),606.5);
  if(type()){
   const c=await PDFLib.PDFDocument.load(await (await fetch('cerfa_15726.pdf')).arrayBuffer()),P=await pdf.copyPages(c,c.getPageIndices());P.forEach(p=>pdf.addPage(p));
   const [,c2,c3,c4]=P.map(p=>stylo([p]));
   for(const [p,o] of [['a_',0],['b_',180]]){if(d[p+'civ'])c2.croix(d[p+'civ']==='mme'?48:190.3,688.7-o,3.4);c2.txt(up(d[p+'nom']),158,667-o,372);c2.txt(d[p+'prenom'],146,647.5-o,388);c2.cases(dmy(d[p+'naiss']),suite(270.7,14.42,8),627-o);
    const m=enc(clean1(d[p+'naisslieu'])).split(' ');let l='';while(m.length&&font.widthOfTextAtSize((l+' '+m[0]).trim(),9)<=248)l=(l+' '+m.shift()).trim();c2.txt(l,299,607.5-o,248,9);c2.txt(m.join(' '),43,588.2-o,496,9); // la seconde ligne commence à gauche
    c2.txt(d[p+'nat'],158,568.7-o,378)}
   if(d.aide)c3.croix(46.7,d.aide==='prop'?514.7:487.8,2.4);if(d.aide==='fixe')c3.txt(clean1(d.montant).replace(/\s*(€|euros?)$/i,''),142,486.4,118);
   if(d.biens)c3.croix(46.7,d.biens==='separation'?340:326.6,2.4);
   const q=src('r_'),lieu=[d[q+'adr'],d[q+'compl'],[d[q+'cp'],d[q+'ville']].map(clean1).filter(Boolean).join(' '),d[q+'pays']].map(clean1).filter(Boolean).join(', ');
   if(d.ou==='mairie'){c3.croix(46.7,246.1,2.4);c3.txt(d[q+'ville'],45,204.4,494)}if(consulat()){c3.croix(46.7,178.9,2.4);c3.txt(lieu,45,137.4,494)}
   await signer({pdf},P[3],'siga',43,530,220,70);await signer({pdf},P[3],'sigb',361,530,180,70);
   c4.txt(d.faita,78,708.6,470);c4.cases(dmy(d.le||today),suite(59.3,12.25,8),654.5);
  }
  pdf.setTitle(`Déclaration conjointe de Pacs (Cerfa 15725*03)${type()?' et convention-type (Cerfa 15726*02)':''}`);return finish(pdf);
 }
});
}
/*FIN pacs*/
/*DOC procvote*/
/* ================= Vote par procuration (Cerfa 14952*04, signé devant l'autorité seulement) ================= */
{
const donne=()=>['donner','deux'].includes(A.d.objet),resilie=()=>['resilier','deux'].includes(A.d.objet),consul=()=>A.d.liste==='consulaire';
const limite=()=>{const [y,...r]=today.split('-');return [+y+(consul()?3:1),...r].join('-')};
// vendredi qui précède le premier tour
const vendredi=()=>{let v=A.d.elecdate;if(!v)return '';do v=addD(v,-1);while(new Date(v+'T12:00:00Z').getUTCDay()!==5);return v};
const election=()=>donne()&&A.d.valable==='election';
const electeur=(p,h,si)=>[{k:p+'civ',l:'Sexe',ty:'radio',o:[['mme','Femme'],['m','Homme']],if:si},
 {row:[{k:p+'prenom',l:'Prénoms',ty:'text'},{k:p+'nom',l:'Nom de naissance',ty:'text'}],if:si},{k:p+'naiss',l:'Date de naissance',ty:'date',if:si},{k:p+'nne',l:'Numéro national d’électeur',ty:'tel',h,if:si}];
add({id:'procvote',t:'Voter par procuration',s:'Cerfa 14952*04 — faire voter quelqu’un à votre place, ou résilier'},'Administrations',
 'vote voter procuration election elections electoral electeur mandataire mandant absent absence bureau scrutin presidentielle legislatives municipales europeennes referendum resilier annuler maprocuration cerfa 14952 04',
 ['Vote par procuration (Cerfa 14952*04)',A.SP+'R12675','service-public.gouv.fr'],{
 key:'attest_procvote_v1',title:'Voter par procuration',sub:'Cerfa 14952*04',
 init:()=>{},
 steps:[
  {t:'Avant de commencer',pre:()=>`<div class="note"><p><b>À quoi sert ce document ?</b> Vous ne pouvez pas aller voter : vous chargez un autre électeur (le <b>mandataire</b>) de voter à votre place, <b>dans votre bureau de vote</b>. L’appli remplit le formulaire officiel <b>Cerfa n° 14952*04</b>. Il sert aussi à <b>résilier</b> une procuration. Vous n’avez pas à justifier votre absence.</p></div>
 <div class="note warn"><ul>
  <li>Le PDF seul ne suffit pas : vous devez ensuite <b>vous présenter en personne</b>, par exemple au commissariat ou à la gendarmerie.</li>
  <li>Le mandataire est libre de voter dans une autre commune, mais il ne peut avoir qu’<b>une seule procuration établie en France</b> par scrutin.</li>
  <li>Un citoyen européen qui n’est pas français peut être choisi seulement pour les élections municipales et européennes.</li>
  <li>Une personne sous tutelle ou curatelle ne peut pas choisir son mandataire judiciaire, ni les personnes qui la prennent en charge dans un établissement ou travaillent à son service.</li>
  <li>Électeur de Nouvelle-Calédonie : il existe un <a href="${A.SP}R61220" target="_blank" rel="noopener">autre formulaire</a>.</li></ul></div>
 <div class="note"><p><b>Préparez :</b> le numéro national d’électeur, le vôtre et celui du mandataire. Il est sur la carte électorale et sur le service <a href="${A.SP}R51788" target="_blank" rel="noopener">« Interroger sa situation électorale »</a>.</p>
  <p>Vous pouvez aussi faire la demande en ligne avec <a href="${A.SP}R58939" target="_blank" rel="noopener">Maprocuration</a>.</p></div>`,fields:[]},
  {t:'Votre demande',fields:[
   {k:'objet',l:'Vous voulez…',ty:'radio',o:[['donner','Donner procuration'],['resilier','Résilier la procuration déjà donnée'],['deux','Résilier l’ancienne procuration et en donner une nouvelle']],h:'La résiliation vaut pour toutes les procurations que vous avez données.'},
   ...electeur('a_','9 chiffres au plus, sur votre carte électorale.'),
   {row:[{k:'a_tel',l:'Téléphone',ty:'tel'},{k:'a_mail',l:'Adresse mail',ty:'email',h:'Facultatif'}]},
   {k:'liste',l:'Vous êtes inscrit sur la liste électorale…',ty:'radio',o:[['commune','D’une commune'],['consulaire','D’un consulat, à l’étranger']]},
   {row:[{k:'commune',l:'Commune',ty:'text',h:'Paris, Lyon, Marseille : ajoutez l’arrondissement.'},{k:'dept',l:'Département',ty:'text',h:'Ou collectivité d’outre-mer'}],if:x=>x.liste==='commune'},
   {row:[{k:'consulat',l:'Consulat de',ty:'text'},{k:'cpays',l:'Pays',ty:'text'}],if:x=>x.liste==='consulaire'}]},
  {t:'La personne qui votera pour vous',pre:()=>donne()?'':`<div class="note"><p>${A.d.objet?'Rien à remplir ici : vous résiliez seulement.':'Choisissez d’abord votre demande, à l’étape précédente.'}</p></div>`,fields:[
   ...electeur('b_','9 chiffres au plus. Demandez-le à cette personne.',donne),
   {k:'valable',l:'La procuration est valable…',ty:'radio',o:[['election','Pour une élection'],['duree','Jusqu’à une date']],if:donne},
   {k:'elec',l:'Quelle élection ?',ty:'text',h:'Exemple : « élection présidentielle ». Si plusieurs élections ont lieu le même jour, la procuration vaut pour toutes.',if:election},
   {k:'elecdate',l:'Date du premier tour',ty:'date',if:election},
   {k:'tours',l:'Pour quel tour ? (un ou deux choix)',ty:'check',o:[['1','Le premier tour'],['2','Le second tour']],if:election},
   {k:'fin',l:'Valable jusqu’au',ty:'date',h:'1 an au plus. 3 ans au plus si vous êtes inscrit sur une liste consulaire.',if:()=>donne()&&A.d.valable==='duree'}]},
  {t:'Récapitulatif et envoi',recap:1,fields:[]}
 ],
 recapSkip:[],recapMore:()=>[],
 missing(){const d=A.d,m=[],vide=k=>!clean1(d[k]);if(!d.objet)m.push('procuration ou résiliation');
  const qui=(p,n)=>{if(vide(p+'nom')||vide(p+'prenom'))m.push(n+' (nom et prénoms)');if(!d[p+'civ'])m.push(n+' (sexe)');if(!d[p+'naiss'])m.push(n+' (date de naissance)');const x=digits(d[p+'nne']);if(!x)m.push(n+' (numéro national d’électeur)');else if(x.length>9)m.push(n+' (numéro national d’électeur : 9 chiffres au plus)')};
  qui('a_','vous');if(vide('a_tel'))m.push('votre téléphone');
  if(!d.liste)m.push('liste électorale');else if(consul()?vide('consulat')||vide('cpays'):vide('commune')||vide('dept'))m.push(consul()?'consulat et pays':'commune et département');
  if(donne()){qui('b_','mandataire');if(digits(d.a_nne)&&digits(d.a_nne)===digits(d.b_nne))m.push('mandataire : même numéro d’électeur que vous');if(!d.valable)m.push('durée de la procuration');
   if(election()){if(vide('elec'))m.push('élection');if(!d.elecdate)m.push('date du premier tour');else if(d.elecdate<(has('tours','2')?addD(today,-31):today))m.push('date du premier tour déjà passée');if(!(d.tours||[]).length)m.push('premier ou second tour')}
   if(d.valable==='duree'){if(!d.fin)m.push('date de fin');else if(d.fin<today)m.push('date de fin déjà passée');else if(d.fin>limite())m.push(`date de fin trop lointaine (${consul()?'3 ans':'1 an'} au plus)`)}}
  return m},
 missWarn:'Vous pouvez quand même créer le PDF et compléter ces cases à la main, lisiblement et sans rature.',
 mailHint:'votre mail, pour l’imprimer',
 reminders:()=>election()&&has('tours','1')&&vendredi()?[{t:'Vote par procuration : dernier jour',date:vendredi(),desc:'Dernier jour, avant minuit, pour faire établir la procuration avant le premier tour. Allez-y bien avant : la mairie doit l’avoir reçue pour que votre mandataire puisse voter.'}]:[],
 recapAfter:()=>`<div class="note warn" style="margin-top:16px"><p><b>Ne signez pas à l’avance</b>, et n’écrivez ni la date ni le lieu. Une signature au doigt ne convient pas ici : vous signerez sur place, à la main, devant la personne qui établit la procuration. Ne remplissez pas les parties réservées à l’administration.</p></div>
 <div class="note"><p><b>Et maintenant ?</b></p><ul>
  <li><b>Imprimez le formulaire sur 2 feuilles, sans recto verso.</b></li>
  <li><b>Allez-y vous-même</b>, avec les 2 feuilles et une <b>pièce d’identité</b>, au choix :<ul><li>dans un <b>commissariat</b> ou une <b>gendarmerie</b>, où que ce soit en France ;</li><li>au <b>tribunal judiciaire</b> dont dépend votre domicile ou votre lieu de travail ;</li><li>dans un autre lieu ouvert au public fixé par le préfet ;</li><li>à l’étranger, à l’<b>ambassade</b> ou au <b>consulat</b>.</li></ul></li>
  <li>Faites signer la 2e feuille, le <b>récépissé</b>, et gardez-la.${donne()?' Votre mandataire n’a pas besoin de venir.':''}</li>
  <li><b>C’est gratuit.</b> En cas de maladie ou de handicap grave, un agent peut se déplacer chez vous : faites-en la demande écrite, avec une attestation sur l’honneur.</li></ul></div>
 ${donne()?`<div class="note"><p><b>Les délais et la suite</b></p><ul>
  <li><b>Faites-le le plus tôt possible.</b> Service-public.gouv.fr fixe la limite au vendredi qui précède chaque tour, à minuit. Si la mairie n’a pas reçu la procuration, votre mandataire ne pourra pas voter.</li>
  <li><b>Prévenez votre mandataire</b> : il devra voter dans <b>votre</b> bureau de vote. Donnez-lui l’adresse.</li>
  <li>Vous êtes finalement disponible ? Vous pouvez voter vous-même, si vous arrivez avant lui.</li>
  <li>Vous pouvez résilier la procuration à tout moment, avec le même formulaire ou sur Maprocuration.</li></ul></div>`:''}`,
 fname:()=>{const n=fnPart(A.d.a_nom);return `${donne()||!A.d.objet?'Procuration_vote':'Resiliation_procuration_vote'}${n?'_'+n:''}_${today}.pdf`},
 mail(){const n=pName('a_');return {to:clean1(A.d.mailto),subj:`Vote par procuration${n?' — '+n:''}`,
  body:`Bonjour,\n\nVeuillez trouver ci-joint le formulaire de vote par procuration (Cerfa 14952*04)${n?' de '+n:''}. Il est à imprimer sur 2 feuilles, sans recto verso, et à signer sur place, devant l’autorité qui établit la procuration.\n\nCordialement,\n${n}`}},
 async build(){
  const d=A.d,f=await champs('cerfa_14952.pdf'),[s1,s2]=f.pages.map(p=>f.stylo([p])),nne=v=>digits(v).slice(0,9);
  // dates : un chiffre sur chaque lettre grise du modèle JJ/MM/AAAA (x = milieu du premier J)
  const date8=(s,v,x,y)=>s.cases(dmy(v),(s===s1?[0,9.2,21.2,30.5,42.5,52.1,61.7,71.3]:[0,13,30,43.1,60.1,73.7,87.3,100.9]).map(e=>[x+e,x+e]),y,s===s1?8.5:10);
  // réponses écrites à la place des champs (un nom de champ inconnu est une erreur) ; un nom très long passe sur deux lignes
  const zone=(n,i=0)=>f.form.getField(n).acroField.getWidgets()[i].getRectangle(),ecrire=(s,n,v,z=8.5)=>{const r=zone(n),w=r.width-3,t=clean1(v);if(f.font.widthOfTextAtSize(f.enc(t),5)>w)s.deux(t,r.x+2,r.y+6.6,r.y+1.2,w,5);else s.txt(t,r.x+2,r.y+1.2,w,z)};
  const coche=(s,n,i)=>{const r=zone(n,i);s.croix(r.x+r.width/2,r.y+r.height/2,s===s1?2.2:3)},un=(s,n,v,a)=>{if(v)coche(s,n,v===a?0:1)};
  ecrire(s1,'Nom de naissance 8',up(d.a_nom));ecrire(s1,'Prenom(s) 12',d.a_prenom);date8(s1,d.a_naiss,91.6,494.3);un(s1,'Case d\'option 1',d.a_civ,'mme');s1.cases(nne(d.a_nne),suite(120.2,11.34,9),482.8,9);
  ecrire(s1,'Téléphone 4',d.a_tel);ecrire(s1,'Courriel 4',d.a_mail);un(s1,'Case d\'option 2',d.liste,'commune');
  if(d.liste==='commune'){ecrire(s1,'Commune 4',d.commune);ecrire(s1,'Departement 3',d.dept)}if(consul()){ecrire(s1,'Consulaire de 6',d.consulat);ecrire(s1,'Pays 3',d.cpays)}
  ecrire(s2,'Nom de naissance 16',up(d.a_nom),10);ecrire(s2,'Prenom(s) 16',d.a_prenom,10);
  if(donne()){coche(s1,'Case à cocher 116');coche(s2,'Case à cocher 105');
   ecrire(s1,'Nom de naissance 13',up(d.b_nom));ecrire(s1,'Prénom 4',d.b_prenom);date8(s1,d.b_naiss,101.6,307.7);un(s1,'Case d\'option 3',d.b_civ,'mme');s1.cases(nne(d.b_nne),suite(130.2,11.34,9),296,9);
   ecrire(s2,'Nom de naissance 15',up(d.b_nom),10);ecrire(s2,'Prenom(s) 15',d.b_prenom,10);un(s1,'Case d\'option 4',d.valable,'election');un(s2,'Case d\'option 6',d.valable,'election');
   if(election()){ecrire(s1,'Pour l\'élection 4',d.elec);ecrire(s2,'Type d\'élection 1  6',d.elec,10);date8(s1,d.elecdate,325.2,268.9);date8(s2,d.elecdate,334.4,519.6);
    if(has('tours','1')){coche(s1,'Case à cocher 117');coche(s2,'Case à cocher 1018')}if(has('tours','2')){coche(s1,'Case à cocher 118');coche(s2,'Case à cocher 1017')}}
   if(d.valable==='duree'){date8(s1,d.fin,83.5,227);date8(s2,d.fin,117.8,424.5)}}
  if(resilie()){coche(s1,'Case à cocher 119');coche(s2,'Case à cocher 1016')}
  return f.finir('Vote par procuration (Cerfa 14952*04)');
 }
});
}
/*FIN procvote*/
/*SUITE*/
};
