import {useEffect,useRef,useState} from 'react'
import {ChevronDown,FolderOpen,Trash2} from 'lucide-react'
import {deleteReelArchive,listReelArchives,type ReelArchiveSummary} from '../lib/reel-archive'

export default function ReelArchives({onOpen,disabled}:{onOpen:(id:string)=>void;disabled:boolean}){
 const [projects,setProjects]=useState<ReelArchiveSummary[]|null>(null)
 const [failed,setFailed]=useState(false)
 const [removing,setRemoving]=useState<string|null>(null)
 const [actionError,setActionError]=useState('')
 const busy=useRef(false)
 const remove=async(project:ReelArchiveSummary)=>{
  if(disabled||busy.current)return
  if(!window.confirm('Delete this saved Reel project? The editable archive will be removed. Your finished video and any copy in Photos will stay.'))return
  busy.current=true;setRemoving(project.id);setActionError('')
  try{
   await deleteReelArchive(project.id)
   setProjects(rows=>rows?.filter(row=>row.id!==project.id)??null)
  }catch{setActionError('Could not delete the saved project. Try again.')}
  finally{busy.current=false;setRemoving(null)}
 }
 useEffect(()=>{
  let live=true
  void listReelArchives().then(rows=>{if(live)setProjects(rows)}).catch(()=>{if(live)setFailed(true)})
  return ()=>{live=false}
 },[])
 return <details className="pc-library-panel pc-library-backup pc-reel-archive">
  <summary className="pc-library-toggle"><span><FolderOpen size={19} aria-hidden="true"/>Saved Reel projects{projects?' ('+projects.length+')':''}</span><ChevronDown className="pc-library-chevron" size={18} aria-hidden="true"/></summary>
  <div className="pc-library-list">
  {actionError&&<p role="alert">{actionError}</p>}
  {failed?<p role="alert">Saved projects could not be read.</p>:!projects?<p>Loading saved projects...</p>:!projects.length?<p>No saved Reel projects yet. After exporting, use Done & clear editor to save the editable project here.</p>:<ul>
   {projects.map(p=><li key={p.id}>
    <div><strong>{p.name}</strong><span>{p.clips} {p.clips===1?'clip':'clips'} ? {new Date(p.createdAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</span></div>
    <div className="pc-reel-archive-actions">
     <button className="button secondary" type="button" disabled={disabled||removing!==null} onClick={()=>onOpen(p.id)} aria-label={'Open '+p.name}>Open project</button>
     <button className="button secondary pc-reel-archive-delete" type="button" disabled={disabled||removing!==null} aria-label={'Delete project '+p.name} title="Delete project" aria-busy={removing===p.id} onClick={()=>void remove(p)}><Trash2 size={17} aria-hidden="true"/></button>
    </div>
   </li>)}
  </ul>}
  </div>
 </details>
}
