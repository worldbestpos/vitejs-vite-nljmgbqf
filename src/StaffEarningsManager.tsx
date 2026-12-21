import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from './supabase';
import './StaffEarningsManager.css';

type Member={user_id:string;role:string}; type Profile={id:string;full_name:string|null};
type Entry={id:string;user_id:string;entry_type:string;amount:number;currency:string;entry_date:string;note:string|null};
const TYPES=[['salary','Salary earned',1],['bonus','Bonus',1],['advance','Money given',-1],['deduction','Other deduction',-1],['salary_paid','Salary paid',-1]] as const;

export default function StaffEarningsManager({companyId,currency,role}:{companyId:string;currency:string;role:string}){
 const owner=role==='owner'||role==='admin'; const [members,setMembers]=useState<Member[]>([]); const [names,setNames]=useState<Record<string,string>>({});
 const [selected,setSelected]=useState(''); const [entries,setEntries]=useState<Entry[]>([]);
 const [salary,setSalary]=useState('0'); const [salaryDay,setSalaryDay]=useState('30'); const [type,setType]=useState('bonus'); const [amount,setAmount]=useState('');
 const [date,setDate]=useState(new Date().toISOString().slice(0,10)); const [note,setNote]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [notice,setNotice]=useState('');
 async function load(){
  setError(''); const {data:auth}=await supabase.auth.getUser(); const id=auth.user?.id||'';
  if(owner){const {data,error:e}=await supabase.from('company_members').select('user_id,role').eq('company_id',companyId).eq('is_active',true);if(e){setError(e.message);return;}const list=(data||[]) as Member[];setMembers(list);const ids=list.map(x=>x.user_id);if(ids.length){const [{data:p,error:pe},{data:s,error:se}]=await Promise.all([supabase.from('profiles').select('id,full_name').in('id',ids),supabase.from('staff_compensation_settings').select('user_id,monthly_salary,salary_day').eq('company_id',companyId)]);if(pe||se){setError(pe?.message||se?.message||'Unable to load staff');return;}const map:Record<string,string>={};(p||[]).forEach((x:Profile)=>map[x.id]=x.full_name||'Staff');setNames(map);const setting=(s||[]).find((x:any)=>x.user_id===selected)|| (s||[])[0];if(setting){setSalary(String(setting.monthly_salary));setSalaryDay(String(setting.salary_day));}setSelected(cur=>ids.includes(cur)?cur:(ids[0]||''));}}
  else setSelected(id);
 }
 async function loadEntries(id=selected){if(!id)return;const {data,error:e}=await supabase.from('staff_ledger_entries').select('id,user_id,entry_type,amount,currency,entry_date,note').eq('company_id',companyId).eq('user_id',id).order('entry_date',{ascending:false}).limit(200);if(e)setError(e.message);else setEntries((data||[]) as Entry[]);}
 useEffect(()=>{void load();},[companyId,owner]);useEffect(()=>{if(selected)void loadEntries(selected);},[selected,companyId]);
 const total=useMemo(()=>entries.reduce((s,e)=>s+Number(e.amount)*(TYPES.find(t=>t[0]===e.entry_type)?.[2]||0),0),[entries]);
 async function saveSalary(e:FormEvent){e.preventDefault();setBusy(true);setError('');const {error:e2}=await supabase.from('staff_compensation_settings').upsert({company_id:companyId,user_id:selected,monthly_salary:Number(salary),salary_day:Number(salaryDay),currency},{onConflict:'company_id,user_id'});setBusy(false);if(e2)setError(e2.message);else setNotice('Salary settings saved.');}
 async function add(e:FormEvent){e.preventDefault();setBusy(true);setError('');const {data:auth}=await supabase.auth.getUser();const {error:e2}=await supabase.from('staff_ledger_entries').insert({company_id:companyId,user_id:selected,entry_type:type,amount:Number(amount),currency,entry_date:date,note:note||null,created_by:auth.user?.id});setBusy(false);if(e2)setError(e2.message);else{setNotice('Staff record added.');setAmount('');setNote('');await loadEntries();}}
 return <div className="staff-earnings"><header><span>TEAM FINANCE</span><h2>{owner?'Staff salary & expenses':'My earnings'}</h2><p>{owner?'Manage each employee’s salary, bonus and advances.':'Your salary, bonuses and payments.'}</p></header>
 {error&&<p className="staff-alert error">{error}</p>}{notice&&<p className="staff-alert success">{notice}</p>}
 {owner&&<section className="staff-card"><label>Choose staff<select value={selected} onChange={e=>setSelected(e.target.value)}>{members.map(m=><option key={m.user_id} value={m.user_id}>{names[m.user_id]||m.user_id.slice(0,8)} · {m.role}</option>)}</select></label>{!members.length&&<p>Add staff in Staff & Permissions first.</p>}</section>}
 {selected&&<><div className="staff-stat"><span>Current ledger balance</span><strong>{currency} {total.toLocaleString()}</strong><small>Salary and bonuses minus advances, deductions and salary paid</small></div>
 {owner&&<form className="staff-card" onSubmit={saveSalary}><h3>{names[selected]||'Staff member'} · Salary setup</h3><div className="staff-grid"><label>Monthly salary<input type="number" min="0" value={salary} onChange={e=>setSalary(e.target.value)}/></label><label>Salary date (day of month)<input type="number" min="1" max="31" value={salaryDay} onChange={e=>setSalaryDay(e.target.value)}/></label></div><button disabled={busy}>Save salary</button></form>}
 {owner&&<form className="staff-card" onSubmit={add}><h3>Add payment or expense</h3><div className="staff-grid"><label>Type<select value={type} onChange={e=>setType(e.target.value)}>{TYPES.map(t=><option key={t[0]} value={t[0]}>{t[1]}</option>)}</select></label><label>Amount ({currency})<input type="number" min="0.01" step="0.01" required value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label>Note<input value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional"/></label></div><button disabled={busy}>Add record</button></form>}
 <section className="staff-card"><h3>Payment history</h3><div className="staff-table"><table><thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Note</th></tr></thead><tbody>{entries.map(e=><tr key={e.id}><td>{e.entry_date}</td><td>{TYPES.find(t=>t[0]===e.entry_type)?.[1]||e.entry_type}</td><td>{currency} {Number(e.amount).toLocaleString()}</td><td>{e.note||'—'}</td></tr>)}</tbody></table>{!entries.length&&<p>No records yet.</p>}</div></section></>}
 </div>;
}
