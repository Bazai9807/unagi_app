(()=>{
  if(location.hostname!=='app.unagi.local')return;
  const overlay=document.createElement('div'),clip=document.createElement('video');
  overlay.id='launch-intro';
  overlay.className='welcome-video';
  overlay.setAttribute('aria-hidden','true');
  clip.muted=true;
  clip.playsInline=true;
  clip.disablePictureInPicture=true;
  clip.preload='auto';
  overlay.append(clip);
  document.body.append(overlay);
  const timeout=setTimeout(finish,9000);
  function finish(){
    if(!overlay.isConnected)return;
    clearTimeout(timeout);
    document.removeEventListener('visibilitychange',onVisibility);
    clip.pause();
    overlay.remove();
    document.dispatchEvent(new Event('launch-ready'));
  }
  function onVisibility(){if(document.hidden)finish();}
  document.addEventListener('visibilitychange',onVisibility);
  clip.addEventListener('ended',()=>{
    if(!overlay.isConnected)return;
    const fade=overlay.animate([{opacity:1},{opacity:0}],{
      duration:1000,easing:'ease-in-out',fill:'forwards'
    });
    fade.finished.then(finish,finish);
  },{once:true});
  clip.addEventListener('error',finish,{once:true});
  clip.addEventListener('playing',()=>{
    // Match WebView's decoded orange in the space beyond the 9:16 frame.
    try{
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(clip,0,0,4,4,0,0,1,1);
      const [r,g,b]=ctx.getImageData(0,0,1,1).data;
      if(r>150&&r>g)overlay.style.backgroundColor='rgb('+r+','+g+','+b+')';
    }catch{}
    clip.classList.add('playing');
  },{once:true});
  clip.src='unagi-intro.mp4';
  clip.play().catch(finish);
})();
