/* Print only known campaign artwork; never accept arbitrary URLs or HTML. */
'use strict';
const campaign=new URLSearchParams(location.search).get('campaign');
const kit=Object.hasOwn(NaviMarketingQR,campaign)?NaviMarketingQR[campaign]:null;
if(kit){
  document.getElementById('label').textContent=kit.label;
  document.getElementById('code').textContent=`Your Navi referral code: ${kit.code}.`;
  document.getElementById('link').textContent=kit.appLink||kit.link;
  const qr=document.getElementById('qr');qr.src=`assets/qr/${encodeURIComponent(campaign)}.svg`;qr.alt=`${kit.label} marketing QR`;qr.hidden=false;
  qr.addEventListener('load',()=>{document.getElementById('print').hidden=false;});
  qr.addEventListener('error',()=>{document.getElementById('status').textContent='QR artwork unavailable. Please return to your dashboard.';});
  document.getElementById('print').addEventListener('click',()=>window.print());
}else{document.getElementById('status').textContent='Choose a QR code from your Marketing dashboard.';}
