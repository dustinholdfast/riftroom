import React,{useEffect,useRef,useState} from 'react';
import './table.css';

type Card={code:string;name:string;fullName?:string;type?:string;index?:number};
export interface ToolState {
  undo?:{id:string;actor:string;action:string;requested:boolean};
  ready:string[];
  deck?:Card[];
}
type Reserve = Card & {count:number};
type Send=(msg:object)=>void;

export function History({entries}:{entries:{text:string;t:number;from?:string}[]}){
  const [filter,set]=useState('All');
  const ref=useRef<HTMLDivElement>(null);
  const follow=useRef(true);
  const list=entries.filter(l=>filter==='All'||(filter==='Chat')===!!l.from).sort((a,b)=>a.t-b.t);
  useEffect(()=>{const el=ref.current;if(el && follow.current)el.scrollTop=el.scrollHeight},[entries,filter]);
  return <>
    <div className="row timeline">{['All','Actions','Chat'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>{follow.current=true;set(f)}}>{f}</button>)}</div>
    <div ref={ref} className="chatlog" role="log" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.clientHeight-el.scrollTop<32}}>
      {list.map((l,i)=><div key={i}><time>{new Date(l.t).toLocaleTimeString([], {hour12:false})}</time> {l.from && <b className="from">{l.from} </b>}{l.text}</div>)}
    </div>
  </>
}

export function TableTools({sideboard,tools,uid,players,send,inspect,toggle}:{
  sideboard:Reserve[];tools:ToolState;uid:string;players:Record<string,{name:string}>;send:Send;inspect:boolean;toggle:()=>void
}){
  const u=tools.undo;
  const choose=(choice:string)=>send({type:'undo',choice,id:u?.id});
  return <section className="table-tools">
    <div className="row">
      <button aria-pressed={inspect} onClick={toggle}>{inspect?'Select a face-up card':'Inspect card'}</button>
      {u && !u.requested && u.actor===uid && <button onClick={()=>choose('request')}>Request undo · {u.action}</button>}
      <details><summary>Controls</summary>
        <p>Hover to preview. Right-click, long-press or press I and select a face-up card to enlarge it. Keyboard users can Tab to a card and press Enter. Choose Read text for abilities. Esc closes inspection. Press / for chat or D to draw in freeform mode.</p>
        <p>Drag a card to another zone in freeform mode. Two connected players can agree to undo the latest action. Revealed information cannot be forgotten.</p>
      </details>
    </div>
    {u?.requested && <div role="status" className="row vote">
      <b>{players[u.actor]?.name} requested undo · {u.action}</b>
      {u.actor!==uid && <button className="primary" onClick={()=>choose('approve')}>Approve</button>}
      <button onClick={()=>choose('decline')}>{u.actor===uid?'Cancel request':'Decline'}</button>
    </div>}
    {tools.deck && (tools.ready.includes(uid)?<p role="status">Deck confirmed · {tools.ready.length} ready for rematch</p>:
      <Sideboard sideboard={sideboard} deck={tools.deck} send={send}/>)}
  </section>
}

function Sideboard({deck,send,sideboard}:{sideboard:Reserve[];deck:Card[];send:Send}){
  const [cards,set]=useState<Card[]>([]);
  const [query,search]=useState('');
  const [slot,pick]=useState(0);
  const [swaps,update]=useState<Record<number,Card>>({});
  const [failed,fail]=useState(false);
  useEffect(()=>{fetch('/cards.json').then(r=>r.json() as Promise<Card[]>).then(list=>set(list.filter(c=>['Unit','Spell','Gear'].includes(c.type||'')))).catch(()=>fail(true))},[]);
  return <div className="vote">
    <h3>Prepare for the rematch</h3>
    <p>Swap cards one-for-one from the catalog. Changes apply to this room only.</p>
    <div className="row">
      <label>Take out<select value={slot} onChange={e=>pick(Number(e.target.value))}>{deck.map((c,i)=><option key={i} value={i}>{i+1}. {c.name}</option>)}</select></label>
      <label>Bring in<input type="search" placeholder="Search units, gear or spells" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    {!!sideboard.length && <details open>
      <summary>Saved sideboard</summary>
      <div className="row">{sideboard.map(c=>
        <button key={c.code} onClick={()=>update({...swaps,[slot]:c})}>{c.count} × {c.fullName||c.name}</button>
      )}</div>
    </details>}
    {failed && <p>Catalog unavailable. You can still keep your current deck.</p>}
    {query.trim() && <div className="row">{cards.filter(c=>(c.fullName||c.name).toLowerCase().includes(query.trim().toLowerCase())).slice(0,8).map(c=>
      <button key={c.code} onClick={()=>{update({...swaps,[slot]:c});search('')}}>{c.fullName||c.name} · {c.code}</button>)}</div>}
    {Object.entries(swaps).map(([i,c])=><p key={i}>{deck[Number(i)].name} → {c.fullName||c.name} <button onClick={()=>{const next={...swaps};delete next[Number(i)];update(next)}}>Remove</button></p>)}
    <button className="primary" onClick={()=>send({type:'rematch_ready',swaps:Object.entries(swaps).map(([index,c])=>({index:deck[Number(index)].index ?? Number(index),code:c.code}))})}>Confirm deck · {Object.keys(swaps).length} swaps</button>
  </div>
}
