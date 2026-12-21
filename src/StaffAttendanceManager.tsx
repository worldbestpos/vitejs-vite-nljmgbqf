import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { supabase } from './supabase';

type AttendanceRow = {
  id: string;
  company_id: string;
  branch_id: string;
  staff_user_id: string;
  work_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  note: string | null;
};

type Props = {
  companyId: string;
  branchId: string;
  branchName: string;
  canManage: boolean;
};

const panel: CSSProperties = { background: 'var(--panel, #fff)', border: '1px solid var(--border, #e5e7eb)', borderRadius: 16, padding: 18 };
const muted: React.CSSProperties = { color: 'var(--muted, #718096)', fontSize: 13 };
const button: React.CSSProperties = { border: 0, borderRadius: 10, padding: '11px 16px', fontWeight: 700, cursor: 'pointer', background: '#16834b', color: '#fff' };
const tableCell: React.CSSProperties = { padding: '11px 10px', borderBottom: '1px solid var(--border, #e5e7eb)', textAlign: 'left', whiteSpace: 'nowrap' };

function localDate() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
function stamp(value: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function hoursBetween(start: string | null, end: string | null) {
  if (!start || !end) return 'In progress';
  const minutes = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export default function StaffAttendanceManager({ companyId, branchId, branchName, canManage }: Props) {
  const [userId, setUserId] = useState('');
  const [todayRow, setTodayRow] = useState<AttendanceRow | null>(null);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [branches, setBranches] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fromDate, setFromDate] = useState(localDate().slice(0, 8) + '01');
  const [toDate, setToDate] = useState(localDate());

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error('Please sign in again.');
      setUserId(auth.user.id);
      const { data: mine, error: mineError } = await supabase
        .from('staff_attendance').select('*').eq('company_id', companyId)
        .eq('staff_user_id', auth.user.id).eq('work_date', localDate()).maybeSingle();
      if (mineError) throw mineError;
      setTodayRow(mine as AttendanceRow | null);

      let query = supabase.from('staff_attendance').select('*').eq('company_id', companyId)
        .gte('work_date', fromDate).lte('work_date', toDate).order('work_date', { ascending: false });
      if (!canManage) query = query.eq('staff_user_id', auth.user.id);
      const { data, error: listError } = await query.limit(500);
      if (listError) throw listError;
      const list = (data || []) as AttendanceRow[];
      setRows(list);
      const staffIds = [...new Set(list.map(row => row.staff_user_id))];
      const branchIds = [...new Set(list.map(row => row.branch_id))];
      if (staffIds.length) {
        const { data: people, error: peopleError } = await supabase.from('profiles').select('id,full_name').in('id', staffIds);
        if (peopleError) throw peopleError;
        const map: Record<string, string> = {};
        (people || []).forEach((person: any) => { map[person.id] = person.full_name || 'Staff member'; });
        setNames(map);
      } else setNames({});
      if (branchIds.length) {
        const { data: locations, error: branchError } = await supabase.from('branches').select('id,branch_name').in('id', branchIds);
        if (branchError) throw branchError;
        const map: Record<string, string> = {};
        (locations || []).forEach((location: any) => { map[location.id] = location.branch_name; });
        setBranches(map);
      } else setBranches({});
    } catch (err: any) { setError(err.message || 'Could not load attendance.'); }
    finally { setLoading(false); }
  }, [companyId, fromDate, toDate, canManage]);

  useEffect(() => { void load(); }, [load]);

  async function clockIn() {
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: saveError } = await supabase.from('staff_attendance').insert({
        company_id: companyId, branch_id: branchId, staff_user_id: userId,
        work_date: localDate(), check_in_at: new Date().toISOString(),
      });
      if (saveError) throw saveError;
      setNotice('You are checked in. Have a productive day!');
      await load();
    } catch (err: any) { setError(err.code === '23505' ? 'You already have an attendance record today.' : err.message || 'Could not check in.'); }
    finally { setBusy(false); }
  }

  async function clockOut() {
    if (!todayRow) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: saveError } = await supabase.from('staff_attendance')
        .update({ check_out_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', todayRow.id).is('check_out_at', null);
      if (saveError) throw saveError;
      setNotice('You are checked out. Your hours have been saved.');
      await load();
    } catch (err: any) { setError(err.message || 'Could not check out.'); }
    finally { setBusy(false); }
  }

  const completed = rows.filter(row => row.check_in_at && row.check_out_at);
  const totalMinutes = completed.reduce((sum, row) => sum + Math.max(0, new Date(row.check_out_at!).getTime() - new Date(row.check_in_at!).getTime()) / 60000, 0);
  const openCount = rows.filter(row => row.check_in_at && !row.check_out_at).length;

  return <div style={{ display: 'grid', gap: 18, color: 'var(--text, #172033)' }}>
    <section style={{ ...panel, background: 'linear-gradient(135deg, #0d2118, #174b31)', color: '#f3fff7', borderColor: '#286b45' }}>
      <div style={{ fontSize: 12, letterSpacing: 1.5, color: '#9ed6b2', fontWeight: 800 }}>LADYBUG • ATTENDANCE</div>
      <h2 style={{ margin: '8px 0' }}>{canManage ? 'Staff attendance' : 'My attendance'}</h2>
      <p style={{ margin: '0 0 16px', color: '#c2dfcd', fontSize: 13 }}>{canManage ? 'Monitor daily attendance and working hours across your shops.' : `Record your working time at ${branchName}.`}</p>
      {!canManage && <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 170 }}>
          <div style={{ fontSize: 12, color: '#a9d5b8' }}>TODAY • {localDate()}</div>
          <strong style={{ fontSize: 19 }}>{todayRow?.check_out_at ? 'Shift completed' : todayRow?.check_in_at ? 'You are checked in' : 'Not checked in yet'}</strong>
          <div style={{ fontSize: 12, color: '#c2dfcd', marginTop: 4 }}>In: {stamp(todayRow?.check_in_at || null)} · Out: {stamp(todayRow?.check_out_at || null)}</div>
        </div>
        {!todayRow ? <button style={button} disabled={busy || loading || !userId} onClick={() => void clockIn()}>{busy ? 'Saving…' : '✓ Clock in'}</button>
          : !todayRow.check_out_at ? <button style={{ ...button, background: '#d97706' }} disabled={busy} onClick={() => void clockOut()}>{busy ? 'Saving…' : 'Clock out'}</button>
          : <span style={{ color: '#b7e6c6', fontWeight: 700 }}>✓ Completed</span>}
      </div>}
      {canManage && <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
        <div><div style={{ fontSize: 12, color: '#a9d5b8' }}>RECORDS</div><strong style={{ fontSize: 22 }}>{rows.length}</strong></div>
        <div><div style={{ fontSize: 12, color: '#a9d5b8' }}>OPEN SHIFTS</div><strong style={{ fontSize: 22 }}>{openCount}</strong></div>
        <div><div style={{ fontSize: 12, color: '#a9d5b8' }}>COMPLETED HOURS</div><strong style={{ fontSize: 22 }}>{Math.floor(totalMinutes / 60)}h {Math.round(totalMinutes % 60)}m</strong></div>
      </div>}
    </section>

    {error && <div role="alert" style={{ ...panel, borderColor: '#dc2626', color: '#b91c1c' }}>{error}</div>}
    {notice && <div role="status" style={{ ...panel, borderColor: '#16834b', color: '#16834b' }}>{notice}</div>}

    <section style={panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'end', marginBottom: 14 }}>
        <div><h3 style={{ margin: '0 0 4px' }}>Attendance history</h3><p style={muted}>Check-in, check-out and total recorded working time.</p></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label style={muted}>From <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} /></label>
          <label style={muted}>To <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} /></label>
        </div>
      </div>
      {loading ? <p style={muted}>Loading attendance…</p> : <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{(canManage ? ['Date','Shop','Staff member','Check in','Check out','Hours'] : ['Date','Check in','Check out','Hours']).map(item => <th key={item} style={tableCell}>{item}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}>
            <td style={tableCell}>{row.work_date}</td>
            {canManage && <><td style={tableCell}>{branches[row.branch_id] || '—'}</td><td style={tableCell}>{names[row.staff_user_id] || 'Staff member'}</td></>}
            <td style={tableCell}>{stamp(row.check_in_at)}</td><td style={tableCell}>{stamp(row.check_out_at)}</td><td style={tableCell}>{hoursBetween(row.check_in_at,row.check_out_at)}</td>
          </tr>)}
          {!rows.length && <tr><td style={tableCell} colSpan={canManage ? 6 : 4}>No attendance records for this period.</td></tr>}</tbody>
        </table>
      </div>}
    </section>
    <p style={muted}>Hours are calculated from recorded clock-in and clock-out times. Breaks are not deducted automatically.</p>
  </div>;
}
