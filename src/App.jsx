import { useState, useEffect, useRef } from "react";

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
const PRIORITIES = ["high", "mid", "low"];
const PRIORITY_COLORS = { high: "#E24B4A", mid: "#EF9F27", low: "#1D9E75" };
const PRIORITY_BG = { high: "#FCEBEB", mid: "#FAEEDA", low: "#E1F5EE" };

const LABELS = ["SANTO MISFIT", "RSTCH", "PRAYER GARDEN", "LOVE", "EXTRA"];
const LABEL_COLORS = { "SANTO MISFIT":"#7F77DD", "RSTCH":"#D4537E", "PRAYER GARDEN":"#1D9E75", "LOVE":"#E24B4A", "EXTRA":"#888780" };
const LABEL_BG = { "SANTO MISFIT":"#EEEDFE", "RSTCH":"#FBEAF0", "PRAYER GARDEN":"#E1F5EE", "LOVE":"#FCEBEB", "EXTRA":"#F1EFE8" };

function getWeekStart(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0,0,0,0);
  return d;
}
function getWeekDays(ws) {
  return Array.from({length:7}, (_,i) => { const d = new Date(ws); d.setDate(d.getDate()+i); return d; });
}
function isSameDay(a,b) { return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate(); }
function getWeekKey(date) {
  const ws = getWeekStart(date);
  return `${ws.getFullYear()}-${String(ws.getMonth()+1).padStart(2,'0')}-${String(ws.getDate()).padStart(2,'0')}`;
}
function parseICS(text) {
  const events = [];
  const blocks = text.split("BEGIN:VEVENT");
  for (let i=1;i<blocks.length;i++) {
    const b = blocks[i];
    const get = k => { const m = b.match(new RegExp(`${k}[^:]*:([^\r\n]+)`)); return m?m[1].trim():null; };
    const summary = get("SUMMARY"), dtstart = get("DTSTART");
    if (!summary||!dtstart) continue;
    const parseDate = s => { if(!s)return null; const c=s.replace(/[TZ]/g,""); return new Date(`${c.slice(0,4)}-${c.slice(4,6)}-${c.slice(6,8)}T${c.slice(8,10)||"00"}:${c.slice(10,12)||"00"}:00`); };
    const start = parseDate(dtstart), end = parseDate(get("DTEND"));
    if (!start) continue;
    events.push({ summary, start, end, allDay: dtstart.length===8 });
  }
  return events;
}

const STORAGE_KEY = "mementomori00_tasks_v3";
const CAL_KEY = "mementomori00_cal_v1";
const NOTIF_KEY = "mementomori00_notif_v1";
const API_KEY = import.meta.env.VITE_ANTHROPIC_API_KEY || "";

async function loadTasks() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)||"{}") } catch{return{}} }
async function saveTasks(t) { try{localStorage.setItem(STORAGE_KEY,JSON.stringify(t))}catch{} }
async function loadCal() { try { return JSON.parse(localStorage.getItem(CAL_KEY)||"[]") } catch{return[]} }
async function saveCal(e) { try{localStorage.setItem(CAL_KEY,JSON.stringify(e))}catch{} }

export default function App() {
  const [view, setView] = useState("weekly");
  const [tasks, setTasks] = useState({});
  const [calEvents, setCalEvents] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [currentWeek, setCurrentWeek] = useState(getWeekStart(new Date()));
  const [selectedDay, setSelectedDay] = useState(new Date());
  const [newTask, setNewTask] = useState("");
  const [newPriority, setNewPriority] = useState("mid");
  const [newDeadline, setNewDeadline] = useState("");
  const [newLabel, setNewLabel] = useState(null);
  const [aiMode, setAiMode] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPreview, setAiPreview] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [calImported, setCalImported] = useState(false);
  const [showCalDrop, setShowCalDrop] = useState(false);
  const [banner, setBanner] = useState(null);
  const [notifTime, setNotifTime] = useState("09:00");
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [notifPermission, setNotifPermission] = useState("default");
  const inputRef = useRef();
  const fileRef = useRef();
  const notifTimer = useRef(null);

  useEffect(() => {
    Promise.all([loadTasks(), loadCal()]).then(([t,c]) => {
      setTasks(t); setCalEvents(c);
      if (c.length>0) setCalImported(true);
      setLoaded(true);
    });
    if ("Notification" in window) setNotifPermission(Notification.permission);
    try {
      const saved = localStorage.getItem(NOTIF_KEY);
      if (saved) { const p = JSON.parse(saved); setNotifTime(p.time||"09:00"); setNotifEnabled(p.enabled||false); }
    } catch {}
  }, []);

  useEffect(() => { if(loaded) saveTasks(tasks); }, [tasks,loaded]);

  useEffect(() => {
    if (!loaded) return;
    const today = new Date();
    const wk = getWeekKey(today);
    const dk = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
    const todayTasks = (tasks[wk]?.[dk]||[]).filter(t=>!t.done);
    if (todayTasks.length > 0) setBanner({ type:"tasks", count:todayTasks.length, items:todayTasks.slice(0,3) });
  }, [loaded]);

  useEffect(() => {
    if (notifTimer.current) clearInterval(notifTimer.current);
    if (!notifEnabled || notifPermission !== "granted") return;
    const check = () => {
      const now = new Date();
      const [h,m] = notifTime.split(":").map(Number);
      if (now.getHours()===h && now.getMinutes()===m && now.getSeconds()<30) {
        const wk = getWeekKey(now);
        const dk = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
        const pending = (tasks[wk]?.[dk]||[]).filter(t=>!t.done);
        if (pending.length>0) new Notification("MEMENTOMORI00", { body:`You have ${pending.length} task${pending.length>1?"s":""} today. First up: ${pending[0].text}` });
      }
    };
    notifTimer.current = setInterval(check, 30000);
    return () => clearInterval(notifTimer.current);
  }, [notifEnabled, notifTime, notifPermission, tasks]);

  async function requestNotifPermission() {
    if (!("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === "granted") { setNotifEnabled(true); saveNotifPrefs(true, notifTime); }
  }
  function saveNotifPrefs(enabled, time) { try { localStorage.setItem(NOTIF_KEY, JSON.stringify({ enabled, time })); } catch {} }

  function handleICS(text) {
    const evs = parseICS(text);
    const ser = evs.map(e=>({...e,start:e.start?.toISOString(),end:e.end?.toISOString()}));
    setCalEvents(ser); saveCal(ser); setCalImported(true); setShowCalDrop(false);
  }
  function onDrop(e) { e.preventDefault(); setDragOver(false); const f=e.dataTransfer.files[0]; if(!f)return; const r=new FileReader(); r.onload=ev=>handleICS(ev.target.result); r.readAsText(f); }
  function onFileChange(e) { const f=e.target.files[0]; if(!f)return; const r=new FileReader(); r.onload=ev=>handleICS(ev.target.result); r.readAsText(f); }

  function addTask(overrides={}) {
    const text = overrides.text || newTask.trim();
    if (!text) return;
    const task = { id:Date.now(), text, priority:overrides.priority||newPriority, deadline:overrides.deadline||newDeadline, label:overrides.label||newLabel, summary:overrides.summary||null, details:overrides.details||null, done:false };
    setTasks(prev => { const wk=prev[weekKey]||{}; const dt=wk[dayKey]||[]; return {...prev,[weekKey]:{...wk,[dayKey]:[...dt,task]}}; });
    setNewTask(""); setNewDeadline(""); setNewLabel(null); setAiPreview(null); setAiInput(""); inputRef.current?.focus();
  }

  async function generateTask() {
    if (!aiInput.trim()) return;
    setAiLoading(true);
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          messages: [{ role:"user", content:`You are a task manager assistant. The user will describe a task in natural language. Extract and return ONLY a JSON object with these fields:
- title: short task title (max 6 words)
- summary: one sentence describing what needs to be done
- details: array of 2-4 short strings with practical info like things needed, location, tips, or steps (keep each under 10 words)
- priority: one of "high", "mid", "low" based on urgency implied

User description: "${aiInput}"

Return ONLY valid JSON, no markdown, no explanation.` }]
        })
      });
      const data = await res.json();
      const raw = data.content.find(b=>b.type==="text")?.text || "{}";
      const parsed = JSON.parse(raw.replace(/```json|```/g,"").trim());
      setAiPreview(parsed);
    } catch(e) {
      setAiPreview({ title:aiInput, summary:"", details:[], priority:"mid" });
    }
    setAiLoading(false);
  }

  function toggleTask(id) {
    setCompleting(id);
    setTimeout(()=>{
      setTasks(prev=>{ const wk=prev[weekKey]||{}; const dt=(wk[dayKey]||[]).map(t=>t.id===id?{...t,done:!t.done}:t); return {...prev,[weekKey]:{...wk,[dayKey]:dt}}; });
      setCompleting(null);
    },400);
  }
  function deleteTask(id) { setTasks(prev=>{ const wk=prev[weekKey]||{}; const dt=(wk[dayKey]||[]).filter(t=>t.id!==id); return {...prev,[weekKey]:{...wk,[dayKey]:dt}}; }); }
  function prevWeek() { const d=new Date(currentWeek); d.setDate(d.getDate()-7); setCurrentWeek(d); setSelectedDay(d); }
  function nextWeek() { const d=new Date(currentWeek); d.setDate(d.getDate()+7); setCurrentWeek(d); setSelectedDay(d); }

  const today = new Date();
  const weekKey = getWeekKey(currentWeek);
  const weekDays = getWeekDays(currentWeek);
  const dayKey = `${selectedDay.getFullYear()}-${selectedDay.getMonth()}-${selectedDay.getDate()}`;
  const dayTasks = (tasks[weekKey]?.[dayKey])||[];
  const dayCalEvents = calEvents.filter(e=>isSameDay(new Date(e.start),selectedDay));
  const doneTasks = dayTasks.filter(t=>t.done).length;
  const isThisWeek = getWeekKey(today)===weekKey;

  const year = today.getFullYear();
  function getYearlyStats() {
    const weeks=[]; const ws=getWeekStart(new Date(year,0,1));
    for(let i=0;i<53;i++){
      const wd=new Date(ws); wd.setDate(wd.getDate()+i*7);
      if(wd.getFullYear()>year) break;
      const wk=getWeekKey(wd); const wdata=tasks[wk]||{};
      let total=0,done=0; Object.values(wdata).forEach(arr=>arr.forEach(t=>{total++;if(t.done)done++;}));
      weeks.push({date:new Date(wd),key:wk,total,done,intensity:total===0?0:Math.min(4,Math.ceil((done/total)*4))});
    }
    return weeks;
  }
  const yearWeeks = getYearlyStats();
  const totalDone = yearWeeks.reduce((a,w)=>a+w.done,0);
  const totalTasks = yearWeeks.reduce((a,w)=>a+w.total,0);
  const intensityColors = ["#2C2C2A22","#5DCAA533","#1D9E7566","#0F6E5699","#085041"];

  function getDayTaskCount(day) { const k=`${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`; return ((tasks[weekKey]?.[k])||[]).length; }
  function formatTime(iso) { if(!iso)return""; const d=new Date(iso); return d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}); }

  const s = {
    wrap: { minHeight:"100vh", background:"#0a0a0a", color:"#f0ede6", fontFamily:"'Inter','SF Pro Display',sans-serif", display:"flex", flexDirection:"column" },
    header: { padding:"1.5rem 1.5rem 0", display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8 },
    logo: { fontSize:13, fontWeight:700, letterSpacing:"0.18em", color:"#f0ede6", opacity:0.9 },
    headerRight: { display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" },
    viewToggle: { display:"flex", gap:4, background:"#1a1a1a", borderRadius:10, padding:3 },
    vtBtn: a => ({ padding:"5px 14px", borderRadius:8, border:"none", cursor:"pointer", fontSize:11, fontWeight:600, letterSpacing:"0.1em", background:a?"#f0ede6":"transparent", color:a?"#0a0a0a":"#888", transition:"all 0.2s" }),
    smallBtn: (color="#4a6080") => ({ background:"none", border:`0.5px solid ${color}33`, borderRadius:8, color, fontSize:10, fontWeight:700, letterSpacing:"0.1em", padding:"5px 12px", cursor:"pointer" }),
    body: { flex:1, padding:"1.25rem 1.5rem 2rem", display:"flex", flexDirection:"column", gap:"1.25rem" },
    banner: (type) => ({ borderRadius:12, padding:"12px 16px", background:type==="tasks"?"#0d1a0d":"#1a0d0d", border:`0.5px solid ${type==="tasks"?"#1D9E7533":"#E24B4A33"}`, display:"flex", flexDirection:"column", gap:6 }),
    bannerTitle: (type) => ({ fontSize:10, fontWeight:700, letterSpacing:"0.12em", color:type==="tasks"?"#1D9E75":"#E24B4A" }),
    bannerClose: { background:"none", border:"none", color:"#555", cursor:"pointer", fontSize:14, alignSelf:"flex-end", padding:0, lineHeight:1 },
    notifPanel: { background:"#111", border:"0.5px solid #222", borderRadius:14, padding:"14px 16px", display:"flex", flexDirection:"column", gap:12 },
    notifRow: { display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 },
    notifLabel: { fontSize:11, color:"#888", letterSpacing:"0.08em" },
    toggle: on => ({ width:36, height:20, borderRadius:10, background:on?"#1D9E75":"#222", border:"none", cursor:"pointer", position:"relative", transition:"background 0.2s", padding:0, flexShrink:0 }),
    toggleKnob: on => ({ position:"absolute", top:3, left:on?17:3, width:14, height:14, borderRadius:7, background:"#f0ede6", transition:"left 0.2s" }),
    timeInput: { background:"#0a0a0a", border:"0.5px solid #2a2a2a", borderRadius:7, color:"#f0ede6", fontSize:12, padding:"4px 8px", fontFamily:"inherit", outline:"none" },
    dropZone: over => ({ border:`1.5px dashed ${over?"#378ADD":"#2a2a2a"}`, borderRadius:14, padding:"24px 16px", display:"flex", flexDirection:"column", alignItems:"center", gap:10, cursor:"pointer", background:over?"#0d1520":"transparent", transition:"all 0.2s" }),
    daysStrip: { display:"flex", gap:6 },
    dayPill: a => ({ flex:1, display:"flex", flexDirection:"column", alignItems:"center", padding:"10px 0", borderRadius:10, cursor:"pointer", border:a?"1.5px solid #f0ede6":"0.5px solid #2a2a2a", background:a?"#1c1c1c":"transparent", transition:"all 0.15s" }),
    dayName: a => ({ fontSize:9, fontWeight:700, letterSpacing:"0.12em", color:a?"#f0ede6":"#555", marginBottom:5 }),
    dayNum: (a,t) => ({ fontSize:15, fontWeight:a?600:400, color:t?"#EF9F27":a?"#f0ede6":"#666" }),
    dayDot: has => ({ width:4, height:4, borderRadius:2, background:has?"#1D9E75":"transparent", marginTop:4 }),
    taskItem: (done,anim) => ({ display:"flex", alignItems:"center", gap:12, padding:"12px 14px", borderRadius:12, background:"#111", border:"0.5px solid #222", transition:"all 0.4s", opacity:anim?0.3:1, transform:anim?"scale(0.97)":"scale(1)" }),
    checkbox: (done,p) => ({ width:18, height:18, borderRadius:5, border:`1.5px solid ${done?PRIORITY_COLORS[p]:"#333"}`, background:done?PRIORITY_COLORS[p]:"transparent", cursor:"pointer", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center", transition:"all 0.3s" }),
    taskText: done => ({ flex:1, fontSize:14, color:done?"#555":"#e0ddd6", textDecoration:done?"line-through":"none", lineHeight:1.4 }),
    priorityBadge: p => ({ fontSize:9, fontWeight:700, letterSpacing:"0.1em", padding:"2px 7px", borderRadius:5, background:PRIORITY_BG[p]+"22", color:PRIORITY_COLORS[p], border:`0.5px solid ${PRIORITY_COLORS[p]}44` }),
    deadlineTxt: { fontSize:10, color:"#555", letterSpacing:"0.05em" },
    delBtn: { background:"none", border:"none", color:"#444", cursor:"pointer", fontSize:14, padding:"0 2px", lineHeight:1 },
    addRow: { display:"flex", flexDirection:"column", gap:8, background:"#111", borderRadius:14, padding:"14px", border:"0.5px solid #222" },
    addInput: { background:"none", border:"none", outline:"none", color:"#f0ede6", fontSize:14, width:"100%", padding:0, fontFamily:"inherit" },
    addControls: { display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" },
    priorityBtn: (p,active) => ({ fontSize:9, fontWeight:700, letterSpacing:"0.1em", padding:"4px 9px", borderRadius:6, cursor:"pointer", border:`1px solid ${active?PRIORITY_COLORS[p]:"#333"}`, background:active?PRIORITY_COLORS[p]+"22":"transparent", color:active?PRIORITY_COLORS[p]:"#555", transition:"all 0.15s" }),
    deadlineInput: { background:"none", border:"0.5px solid #2a2a2a", borderRadius:7, color:"#888", fontSize:11, padding:"4px 8px", fontFamily:"inherit", outline:"none" },
    addBtn: { marginLeft:"auto", background:"#f0ede6", color:"#0a0a0a", border:"none", borderRadius:8, padding:"6px 16px", fontWeight:700, fontSize:12, cursor:"pointer", letterSpacing:"0.06em" },
    emptyState: { display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", color:"#333", fontSize:13, letterSpacing:"0.1em", gap:8, padding:"2rem 0" },
    calEventItem: { display:"flex", alignItems:"center", gap:10, padding:"10px 14px", borderRadius:10, background:"#0d0d1a", border:"0.5px solid #1a1a3a" },
    statCard: { flex:1, background:"#111", border:"0.5px solid #1e1e1e", borderRadius:12, padding:"14px 16px" },
    heatCell: (intensity,isNow) => ({ width:14, height:14, borderRadius:3, background:intensityColors[intensity], border:isNow?"1px solid #EF9F27":"none", flexShrink:0 }),
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <span style={s.logo}>MEMENTOMORI00</span>
        <div style={s.headerRight}>
          <button style={s.smallBtn(notifEnabled?"#1D9E75":"#4a6080")} onClick={()=>setShowNotifPanel(v=>!v)}>
            {notifEnabled?"● REMINDERS ON":"REMINDERS"}
          </button>
          <button style={s.smallBtn(calImported?"#378ADD":"#4a6080")} onClick={()=>setShowCalDrop(v=>!v)}>
            {calImported?"● CAL SYNCED":"+ CALENDAR"}
          </button>
          <div style={s.viewToggle}>
            <button style={s.vtBtn(view==="weekly")} onClick={()=>setView("weekly")}>WEEKLY</button>
            <button style={s.vtBtn(view==="yearly")} onClick={()=>setView("yearly")}>YEARLY</button>
          </div>
        </div>
      </div>

      <div style={s.body}>
        {showNotifPanel && (
          <div style={s.notifPanel}>
            <div style={{fontSize:10,color:"#555",letterSpacing:"0.12em",fontWeight:700}}>DAILY REMINDERS</div>
            <div style={s.notifRow}>
              <span style={s.notifLabel}>BROWSER NOTIFICATIONS</span>
              {notifPermission==="granted" ? (
                <button style={s.toggle(notifEnabled)} onClick={()=>{ const v=!notifEnabled; setNotifEnabled(v); saveNotifPrefs(v,notifTime); }}>
                  <div style={s.toggleKnob(notifEnabled)}/>
                </button>
              ) : (
                <button style={{...s.smallBtn("#EF9F27"),fontSize:10}} onClick={requestNotifPermission}>ALLOW NOTIFICATIONS</button>
              )}
            </div>
            {notifEnabled && notifPermission==="granted" && (
              <div style={s.notifRow}>
                <span style={s.notifLabel}>REMIND ME AT</span>
                <input type="time" style={s.timeInput} value={notifTime} onChange={e=>{ setNotifTime(e.target.value); saveNotifPrefs(notifEnabled,e.target.value); }}/>
              </div>
            )}
            {notifPermission==="denied" && <span style={{fontSize:11,color:"#E24B4A"}}>Notifications blocked — enable them in your browser settings.</span>}
            <div style={{fontSize:10,color:"#333",letterSpacing:"0.06em"}}>You'll also see a banner with today's tasks every time you open the app.</div>
          </div>
        )}

        {showCalDrop && (
          <div style={s.dropZone(dragOver)} onDragOver={e=>{e.preventDefault();setDragOver(true);}} onDragLeave={()=>setDragOver(false)} onDrop={onDrop} onClick={()=>fileRef.current?.click()}>
            <input ref={fileRef} type="file" accept=".ics" style={{display:"none"}} onChange={onFileChange}/>
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <rect x="3" y="5" width="22" height="20" rx="3" stroke="#378ADD" strokeWidth="1.2"/>
              <path d="M9 3v4M19 3v4M3 11h22" stroke="#378ADD" strokeWidth="1.2" strokeLinecap="round"/>
              <path d="M14 16v5M11 18l3-2 3 2" stroke="#1D9E75" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span style={{fontSize:12,color:"#555",letterSpacing:"0.08em"}}>DROP YOUR .ICS FILE HERE</span>
            <span style={{fontSize:10,color:"#333",letterSpacing:"0.06em"}}>OR CLICK TO BROWSE</span>
            {calImported && <span style={{fontSize:10,color:"#1D9E75"}}>{calEvents.length} EVENTS LOADED</span>}
          </div>
        )}

        {banner && (
          <div style={s.banner(banner.type)}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={s.bannerTitle(banner.type)}>TODAY — {banner.count} TASK{banner.count>1?"S":""} PENDING</span>
              <button style={s.bannerClose} onClick={()=>setBanner(null)}>×</button>
            </div>
            {banner.items.map((t,i)=>(
              <div key={i} style={{fontSize:13,color:"#aaa"}}>
                <span style={{color:PRIORITY_COLORS[t.priority],marginRight:6}}>▪</span>{t.text}
              </div>
            ))}
            {banner.count>3 && <span style={{fontSize:11,color:"#555"}}>+{banner.count-3} more</span>}
          </div>
        )}

        {view==="weekly" && (
          <>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <button style={s.smallBtn()} onClick={prevWeek}>←</button>
              <span style={{fontSize:13,color:"#888",letterSpacing:"0.08em"}}>
                {weekDays[0].getDate()} {MONTHS[weekDays[0].getMonth()]} — {weekDays[6].getDate()} {MONTHS[weekDays[6].getMonth()]} {weekDays[6].getFullYear()}
                {isThisWeek && <span style={{color:"#EF9F27",marginLeft:8,fontSize:10,fontWeight:700}}>THIS WEEK</span>}
              </span>
              <button style={s.smallBtn()} onClick={nextWeek}>→</button>
            </div>

            <div style={s.daysStrip}>
              {weekDays.map((day,i)=>{
                const active=isSameDay(day,selectedDay), isToday=isSameDay(day,today);
                return (
                  <div key={i} style={s.dayPill(active)} onClick={()=>setSelectedDay(day)}>
                    <span style={s.dayName(active)}>{DAYS[i]}</span>
                    <span style={s.dayNum(active,isToday)}>{day.getDate()}</span>
                    <div style={s.dayDot(getDayTaskCount(day)>0)}/>
                  </div>
                );
              })}
            </div>

            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{fontSize:13,color:"#555",letterSpacing:"0.06em"}}>
                {DAYS[weekDays.findIndex(d=>isSameDay(d,selectedDay))]} · {selectedDay.getDate()} {MONTHS[selectedDay.getMonth()]}
              </span>
              {dayTasks.length>0 && <span style={{fontSize:11,color:"#555"}}><span style={{color:"#1D9E75",fontWeight:600}}>{doneTasks}</span>/{dayTasks.length} done</span>}
            </div>

            {dayCalEvents.length>0 && (
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                <span style={{fontSize:9,color:"#2a4060",letterSpacing:"0.12em",fontWeight:700}}>CALENDAR</span>
                {dayCalEvents.map((ev,i)=>(
                  <div key={i} style={s.calEventItem}>
                    <div style={{width:6,height:6,borderRadius:3,background:"#378ADD",flexShrink:0}}/>
                    <span style={{flex:1,fontSize:13,color:"#9ab5d4"}}>{ev.summary}</span>
                    <span style={{fontSize:10,color:"#4a6080"}}>{ev.allDay?"ALL DAY":formatTime(ev.start)}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              {dayTasks.length===0&&dayCalEvents.length===0&&(
                <div style={s.emptyState}><span>NO TASKS</span><span style={{fontSize:10,color:"#2a2a2a"}}>ADD SOMETHING BELOW</span></div>
              )}
              {[...dayTasks].sort((a,b)=>({high:0,mid:1,low:2}[a.priority]-{high:0,mid:1,low:2}[b.priority])).map(task=>(
                <div key={task.id} style={s.taskItem(task.done,completing===task.id)}>
                  <div style={s.checkbox(task.done,task.priority)} onClick={()=>toggleTask(task.id)}>
                    {task.done&&<svg width="10" height="8" viewBox="0 0 10 8"><path d="M1 4l3 3 5-6" stroke="#fff" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  </div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={s.taskText(task.done)}>{task.text}</div>
                    {task.summary&&<div style={{fontSize:11,color:"#666",marginTop:3,lineHeight:1.4}}>{task.summary}</div>}
                    {task.details?.length>0&&(
                      <div style={{display:"flex",flexWrap:"wrap",gap:4,marginTop:5}}>
                        {task.details.map((d,i)=><span key={i} style={{fontSize:9,color:"#555",background:"#1a1a1a",border:"0.5px solid #2a2a2a",borderRadius:5,padding:"2px 7px"}}>{d}</span>)}
                      </div>
                    )}
                    {task.deadline&&<div style={s.deadlineTxt}>DUE {task.deadline}</div>}
                  </div>
                  <span style={s.priorityBadge(task.priority)}>{task.priority.toUpperCase()}</span>
                  {task.label&&<span style={{fontSize:9,fontWeight:700,letterSpacing:"0.08em",padding:"2px 7px",borderRadius:5,background:LABEL_BG[task.label]+"33",color:LABEL_COLORS[task.label],border:`0.5px solid ${LABEL_COLORS[task.label]}44`,whiteSpace:"nowrap"}}>{task.label}</span>}
                  <button style={s.delBtn} onClick={()=>deleteTask(task.id)}>×</button>
                </div>
              ))}
            </div>

            <div style={s.addRow}>
              <div style={{display:"flex",gap:4,marginBottom:4}}>
                <button onClick={()=>{setAiMode(false);setAiPreview(null);}} style={{fontSize:9,fontWeight:700,letterSpacing:"0.1em",padding:"4px 10px",borderRadius:6,cursor:"pointer",border:`1px solid ${!aiMode?"#f0ede6":"#2a2a2a"}`,background:!aiMode?"#f0ede622":"transparent",color:!aiMode?"#f0ede6":"#555",transition:"all 0.15s"}}>MANUAL</button>
                <button onClick={()=>setAiMode(true)} style={{fontSize:9,fontWeight:700,letterSpacing:"0.1em",padding:"4px 10px",borderRadius:6,cursor:"pointer",border:`1px solid ${aiMode?"#7F77DD":"#2a2a2a"}`,background:aiMode?"#7F77DD22":"transparent",color:aiMode?"#7F77DD":"#555",transition:"all 0.15s"}}>AI DESCRIBE</button>
              </div>

              {!aiMode ? (
                <>
                  <input ref={inputRef} style={s.addInput} placeholder="Add a task..." value={newTask} onChange={e=>setNewTask(e.target.value)} onKeyDown={e=>e.key==="Enter"&&addTask()}/>
                  <div style={s.addControls}>
                    {PRIORITIES.map(p=><button key={p} style={s.priorityBtn(p,newPriority===p)} onClick={()=>setNewPriority(p)}>{p.toUpperCase()}</button>)}
                    <input type="date" style={s.deadlineInput} value={newDeadline} onChange={e=>setNewDeadline(e.target.value)}/>
                    <button style={s.addBtn} onClick={()=>addTask()}>ADD</button>
                  </div>
                  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                    {LABELS.map(l=><button key={l} onClick={()=>setNewLabel(newLabel===l?null:l)} style={{fontSize:9,fontWeight:700,letterSpacing:"0.08em",padding:"4px 9px",borderRadius:6,cursor:"pointer",border:`1px solid ${newLabel===l?LABEL_COLORS[l]:"#2a2a2a"}`,background:newLabel===l?LABEL_BG[l]+"22":"transparent",color:newLabel===l?LABEL_COLORS[l]:"#444",transition:"all 0.15s"}}>{l}</button>)}
                  </div>
                </>
              ) : (
                <>
                  {!aiPreview ? (
                    <>
                      <textarea style={{...s.addInput,resize:"none",minHeight:60,lineHeight:1.5}} placeholder="Describe your task in plain language..." value={aiInput} onChange={e=>setAiInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();generateTask();}}}/>
                      <div style={{display:"flex",justifyContent:"flex-end"}}>
                        <button style={{...s.addBtn,background:aiLoading?"#333":"#7F77DD",color:"#fff",minWidth:80}} onClick={generateTask} disabled={aiLoading}>{aiLoading?"THINKING...":"GENERATE ↗"}</button>
                      </div>
                    </>
                  ) : (
                    <div style={{display:"flex",flexDirection:"column",gap:10}}>
                      <div style={{background:"#0d0d18",border:"0.5px solid #2a2a3a",borderRadius:10,padding:"12px 14px",display:"flex",flexDirection:"column",gap:6}}>
                        <span style={{fontSize:14,fontWeight:500,color:"#f0ede6"}}>{aiPreview.title}</span>
                        {aiPreview.summary&&<span style={{fontSize:12,color:"#777",lineHeight:1.4}}>{aiPreview.summary}</span>}
                        {aiPreview.details?.length>0&&(
                          <div style={{display:"flex",flexWrap:"wrap",gap:4,marginTop:2}}>
                            {aiPreview.details.map((d,i)=><span key={i} style={{fontSize:9,color:"#555",background:"#1a1a1a",border:"0.5px solid #2a2a2a",borderRadius:5,padding:"2px 7px"}}>{d}</span>)}
                          </div>
                        )}
                      </div>
                      <div style={s.addControls}>
                        {PRIORITIES.map(p=><button key={p} style={s.priorityBtn(p,(aiPreview.priority||newPriority)===p)} onClick={()=>setAiPreview(prev=>({...prev,priority:p}))}>{p.toUpperCase()}</button>)}
                        <input type="date" style={s.deadlineInput} value={newDeadline} onChange={e=>setNewDeadline(e.target.value)}/>
                      </div>
                      <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                        {LABELS.map(l=><button key={l} onClick={()=>setNewLabel(newLabel===l?null:l)} style={{fontSize:9,fontWeight:700,letterSpacing:"0.08em",padding:"4px 9px",borderRadius:6,cursor:"pointer",border:`1px solid ${newLabel===l?LABEL_COLORS[l]:"#2a2a2a"}`,background:newLabel===l?LABEL_BG[l]+"22":"transparent",color:newLabel===l?LABEL_COLORS[l]:"#444",transition:"all 0.15s"}}>{l}</button>)}
                      </div>
                      <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
                        <button style={{...s.addBtn,background:"transparent",color:"#555",border:"0.5px solid #333"}} onClick={()=>setAiPreview(null)}>REDO</button>
                        <button style={{...s.addBtn,background:"#7F77DD"}} onClick={()=>addTask({text:aiPreview.title,summary:aiPreview.summary,details:aiPreview.details,priority:aiPreview.priority||newPriority})}>ADD TASK</button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {view==="yearly" && (
          <>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
              <span style={{fontSize:22,fontWeight:500,letterSpacing:"0.04em"}}>{year}</span>
              <span style={{fontSize:11,color:"#555",letterSpacing:"0.1em"}}>YEAR AT A GLANCE</span>
            </div>
            <div style={{display:"flex",gap:12}}>
              {[["TASKS DONE",totalDone],["TOTAL TASKS",totalTasks],["COMPLETION",totalTasks===0?"—":Math.round(totalDone/totalTasks*100)+"%"]].map(([label,val])=>(
                <div key={label} style={s.statCard}>
                  <div style={{fontSize:10,color:"#555",letterSpacing:"0.12em",marginBottom:6}}>{label}</div>
                  <div style={{fontSize:22,fontWeight:500,color:"#f0ede6"}}>{val}</div>
                </div>
              ))}
            </div>
            <div style={{background:"#111",border:"0.5px solid #1e1e1e",borderRadius:14,padding:16}}>
              <div style={{fontSize:10,color:"#555",letterSpacing:"0.1em",marginBottom:10}}>WEEKLY COMPLETION HEATMAP</div>
              <div style={{display:"flex",gap:4,marginBottom:8,flexWrap:"wrap"}}>
                {MONTHS.map(m=><span key={m} style={{fontSize:9,color:"#444",letterSpacing:"0.08em",minWidth:28}}>{m}</span>)}
              </div>
              <div style={{display:"flex",gap:3,flexWrap:"wrap"}}>
                {yearWeeks.map((w,i)=><div key={i} style={s.heatCell(w.intensity,getWeekKey(today)===w.key)} title={`${w.date.toDateString()}: ${w.done}/${w.total}`}/>)}
              </div>
              <div style={{display:"flex",alignItems:"center",gap:6,marginTop:10}}>
                <span style={{fontSize:10,color:"#555"}}>LESS</span>
                {[0,1,2,3,4].map(i=><div key={i} style={{width:12,height:12,borderRadius:3,background:intensityColors[i]}}/>)}
                <span style={{fontSize:10,color:"#555"}}>MORE</span>
                <span style={{marginLeft:"auto",fontSize:10,color:"#EF9F2799"}}>■ CURRENT WEEK</span>
              </div>
            </div>
            <div style={{background:"#111",border:"0.5px solid #1e1e1e",borderRadius:14,padding:16}}>
              <div style={{fontSize:10,color:"#555",letterSpacing:"0.1em",marginBottom:10}}>ACTIVE WEEKS</div>
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {yearWeeks.filter(w=>w.total>0).slice(-5).reverse().map((w,i)=>(
                  <div key={i} style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:10,color:"#555",width:80,flexShrink:0}}>{MONTHS[w.date.getMonth()]} {w.date.getDate()}</span>
                    <div style={{flex:1,height:4,borderRadius:2,background:"#1a1a1a",overflow:"hidden"}}>
                      <div style={{height:"100%",width:`${w.total===0?0:Math.round(w.done/w.total*100)}%`,background:"#1D9E75",borderRadius:2,transition:"width 0.4s"}}/>
                    </div>
                    <span style={{fontSize:10,color:"#555",width:40,textAlign:"right"}}>{w.done}/{w.total}</span>
                  </div>
                ))}
                {yearWeeks.filter(w=>w.total>0).length===0&&<span style={{fontSize:12,color:"#333",letterSpacing:"0.08em"}}>NO DATA YET</span>}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}