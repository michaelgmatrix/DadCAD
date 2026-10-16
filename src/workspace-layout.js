// Reversible workspace shell; existing controls and their listeners are retained.
export function initWorkspaceLayout(){
  const $=s=>document.querySelector(s),main=$('main'),left=$('.leftpanel'),right=$('.rightpanel'),toolbar=$('.toolbar');
  const originalLeft=[...left.children],heading=originalLeft[0],palette=$('#palette');
  const rail=document.createElement('nav');rail.className='workspace-rail';rail.setAttribute('aria-label','Workspace panels');
  const tray=document.createElement('aside');tray.className='workspace-tray';tray.id='workspaceShapes';tray.setAttribute('aria-label','Shapes');
  const trayHeader=document.createElement('div');trayHeader.className='workspace-tray-heading';trayHeader.textContent='Shapes';tray.append(trayHeader);
  const mode=document.createElement('button');mode.id='workspaceLayoutToggle';mode.title='Switch layouts without changing your model';$('footer').prepend(mode);
  const controls={};let active=true,state={shapes:false,objects:true,inspector:true,tools:true};
  try{active=localStorage.getItem('dadcad.layout')!=='classic';const saved=JSON.parse(localStorage.getItem('dadcad.panels')||'null');if(saved)for(const key in state)if(typeof saved[key]==='boolean')state[key]=saved[key];}catch{}
  left.id='workspaceObjects';right.id='workspaceInspector';toolbar.id='workspaceTools';
  for(const [key,label,id,icon]of [['shapes','Shapes',tray.id,'M4 7 12 3 20 7v10l-8 4-8-4Z M4 7l8 4 8-4 M12 11v10'],['objects','Objects',left.id,'M7 5h14 M7 12h14 M7 19h14 M3 5h1 M3 12h1 M3 19h1'],['inspector','Inspector',right.id,'M3 6h18 M3 12h18 M3 18h18 M8 3v6 M16 9v6 M10 15v6'],['tools','Tools',toolbar.id,'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z']]){
    const button=document.createElement('button');button.type='button';button.id='workspaceToggle'+label;button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icon+'"/></svg><span>'+label+'</span>';button.setAttribute('aria-controls',id);button.onclick=()=>{state[key]=!state[key];applyPanels();};rail.append(button);controls[key]=button;
  }
  const focus=document.createElement('button');focus.id='workspaceFocus';focus.textContent='Focus';focus.title='Hide or restore all panels';let previous=null;
  focus.onclick=()=>{if(Object.values(state).some(Boolean)){previous={...state};for(const key in state)state[key]=false;}else state=previous||{shapes:false,objects:true,inspector:true,tools:true};applyPanels();};rail.append(focus);
  const closers=[];for(const [host,key,label]of [[trayHeader,'shapes','Shapes'],[left.querySelectorAll('.panelheading')[1],'objects','Objects'],[right.querySelector('.panelheading'),'inspector','Inspector']]){
    const button=document.createElement('button');button.className='workspace-collapse';button.type='button';button.textContent='−';button.setAttribute('aria-label','Collapse '+label);button.onclick=()=>{state[key]=false;applyPanels();};host.append(button);closers.push(button);
  }
  function applyPanels(){
    for(const [key,button]of Object.entries(controls)){document.body.classList.toggle('panel-'+key,active&&state[key]);button.setAttribute('aria-expanded',String(active&&state[key]));button.classList.toggle('active',state[key]);}
    focus.textContent=Object.values(state).some(Boolean)?'Focus':'Restore';
    try{localStorage.setItem('dadcad.panels',JSON.stringify(state));}catch{}
  }
  function setLayout(value){
    active=value;document.body.classList.toggle('workspace-layout',active);mode.textContent=active?'Classic layout':'Workspace layout';
    if(active){tray.append(palette);main.append(rail,tray);heading.hidden=true;originalLeft[2].hidden=true;}
    else{for(const child of originalLeft)left.append(child);rail.remove();tray.remove();heading.hidden=false;originalLeft[2].hidden=false;}
    for(const button of closers)button.hidden=!active;applyPanels();
    try{localStorage.setItem('dadcad.layout',active?'workspace':'classic');}catch{}
    window.dispatchEvent(new Event('resize'));
  }
  mode.onclick=()=>setLayout(!active);
  // A tool that needs a panel makes that panel visible, even after Focus mode.
  for(const id of ['#edgeTool','#rulerToggle'])$(id).addEventListener('click',()=>{if(active){state.inspector=true;applyPanels();}});
  setLayout(active);
}
