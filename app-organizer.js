
const cfg = window.APP_CONFIG || {};

const configured =
  cfg.SUPABASE_URL &&
  !cfg.SUPABASE_URL.includes("YOUR_") &&
  cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_ANON_KEY.includes("YOUR_");

const db = configured
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

let teamsCache = [];
let adminTeamsCache = [];
let resultsCache = [];
let profileTeamsCache = [];
let profileResultsCache = [];

let activeTournament = null;
let selectedTournamentId = null;
let tournamentsCache = [];
let scheduleCache = [];

let settings = {
  entry_fee: 0,
  bkash_number: "",
  payment_instructions: ""
};

/* COMMON */

function msg(el, text, error = false) {
  if (!el) return;
  el.textContent = text;
  el.style.color = error ? "#ff8798" : "var(--accent)";
}

function ready() {
  if (db) return true;
  alert("Supabase setup is not complete. Check SETUP.md.");
  return false;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function safeImage(url) {
  if (!url) return "";
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "https:" ? esc(parsed.href) : "";
  } catch {
    return "";
  }
}

function placeholder() {
  return "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100%" height="100%" fill="#293348"/><text x="50%" y="55%" fill="#37a9ff" font-size="28" text-anchor="middle">FF</text></svg>'
  );
}

async function uploadImage(file, path) {
  if (!file || !file.size) return null;

  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  const maxBytes = 5 * 1024 * 1024;
  if (!allowedTypes.has(file.type)) {
    throw new Error("Only JPG, PNG, and WebP images are accepted.");
  }
  if (file.size > maxBytes) {
    throw new Error("Each uploaded image must be 5 MB or smaller.");
  }

  const ext = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const name = path + "/" + crypto.randomUUID() + "." + ext;

  const { error } = await db.storage
    .from("tournament-media")
    .upload(name, file, {
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  return db.storage
    .from("tournament-media")
    .getPublicUrl(name).data.publicUrl;
}


/* POLISHED ADMIN FEEDBACK */
function showAdminToast(message, type = "info") {
  let host = document.querySelector("#adminToastHost");
  if (!host) {
    host = document.createElement("div");
    host.id = "adminToastHost";
    host.className = "admin-toast-host";
    document.body.appendChild(host);
  }
  const toast = document.createElement("div");
  toast.className = "admin-toast " + (type === "error" ? "is-error" : type === "success" ? "is-success" : "");
  toast.innerHTML = '<span class="admin-toast-icon">' + (type === "error" ? "!" : type === "success" ? "✓" : "i") + '</span><span class="admin-toast-message"></span><button type="button" aria-label="Dismiss">×</button>';
  toast.querySelector(".admin-toast-message").textContent = String(message ?? "");
  toast.querySelector("button").onclick = () => toast.remove();
  host.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  setTimeout(() => { toast.classList.remove("is-visible"); setTimeout(() => toast.remove(), 220); }, 5200);
}
window.alert = message => showAdminToast(message, /could not|failed|error|denied|nothing was deleted/i.test(String(message)) ? "error" : "success");

function askConfirmation(message, options = {}) {
  return new Promise(resolve => {
    document.querySelector("#adminConfirmModal")?.remove();
    const modal = document.createElement("div");
    modal.id = "adminConfirmModal";
    modal.className = "admin-confirm-overlay";
    const danger = options.danger !== false;
    modal.innerHTML = '<section class="admin-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="adminConfirmTitle"><div class="admin-confirm-mark">' + (danger ? "!" : "?") + '</div><p class="admin-confirm-kicker">NEXT GEN · ADMIN ACTION</p><h3 id="adminConfirmTitle">Please confirm</h3><p class="admin-confirm-copy"></p><div class="admin-confirm-actions"><button type="button" class="btn btn-outline admin-confirm-cancel">Cancel</button><button type="button" class="btn admin-confirm-accept"></button></div></section>';
    modal.querySelector(".admin-confirm-copy").textContent = String(message ?? "");
    modal.querySelector(".admin-confirm-accept").textContent = options.confirmText || "Confirm";
    modal.querySelector(".admin-confirm-accept").classList.toggle("danger", danger);
    const finish = value => { document.removeEventListener("keydown", onKey); modal.remove(); resolve(value); };
    modal.querySelector(".admin-confirm-cancel").onclick = () => finish(false);
    modal.querySelector(".admin-confirm-accept").onclick = () => finish(true);
    modal.addEventListener("click", event => { if (event.target === modal) finish(false); });
    const onKey = event => { if (event.key === "Escape") { document.removeEventListener("keydown", onKey); finish(false); } };
    document.addEventListener("keydown", onKey);
    document.body.appendChild(modal);
    modal.querySelector(".admin-confirm-accept").focus();
  });
}

/* PLAYER INPUTS */

function playerInputs() {
  $("#players").innerHTML = Array.from({ length: 5 }, (_, i) => `
    <div class="player-input">
      <label>
        ${i === 4 ? "Substitute" : "Player " + (i + 1)} IGN
        <input name="player${i + 1}" ${i < 4 ? "required" : ""} maxlength="35" placeholder="In-game name">
      </label>
      <label>Player UID (Optional)
        <input name="uid${i + 1}" maxlength="30" placeholder="Leave blank if unavailable">
      </label>
      <label>
        Picture (Optional)
        <input
          name="photo${i + 1}"
          type="file"
          accept="image/*"
        >
      </label>
      <label>
        Battle Role (Optional)
        <select name="role${i + 1}" class="player-role-select" data-player-index="${i + 1}">
          <option value="">Select role (optional)</option>
          <option value="Sniper">Sniper</option>
          <option value="Rusher">Rusher</option>
          <option value="2nd Rusher">2nd Rusher</option>
          <option value="Supporter">Supporter</option>
          <option value="Assaulter">Assaulter</option>
          <option value="Bomber">Bomber</option>
          <option value="IGL">IGL</option>
        </select>
      </label>
      <label class="secondary-role-wrap" id="secondaryRoleWrap${i + 1}" hidden>
        IGL Secondary Role
        <select name="secondaryRole${i + 1}">
          <option value="">Select second role</option>
          <option value="Sniper">Sniper</option>
          <option value="Rusher">Rusher</option>
          <option value="2nd Rusher">2nd Rusher</option>
          <option value="Supporter">Supporter</option>
          <option value="Assaulter">Assaulter</option>
          <option value="Bomber">Bomber</option>
        </select>
      </label>
    </div>
  `).join("");

  $("#players").querySelectorAll(".player-role-select").forEach(select => {
    select.addEventListener("change", () => {
      if (select.value === "IGL") {
        const anotherIGL = [...$("#players").querySelectorAll(".player-role-select")]
          .some(other => other !== select && other.value === "IGL");
        if (anotherIGL) {
          select.value = "";
          alert("Only one player in the squad can be IGL.");
        }
      }
      const wrap = $("#secondaryRoleWrap" + select.dataset.playerIndex);
      const secondary = wrap.querySelector("select");
      wrap.hidden = select.value !== "IGL";
      secondary.required = select.value === "IGL";
      if (select.value !== "IGL") secondary.value = "";
    });
  });
}

/* TOURNAMENT SYSTEM */

let activeTournamentsCache = [];
let publicSchedulesByTournament = {};
let selectedPublicTournamentId = null;

async function loadActiveTournament() {
  if (!db) return null;

  const { data, error } = await db
    .from("tournaments")
    .select("*")
    .eq("is_active", true)
    .eq("is_archived", false)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error.message);
    activeTournamentsCache = [];
    activeTournament = null;
    return null;
  }

  activeTournamentsCache = data || [];
  const scheduleEntries = await Promise.all(activeTournamentsCache.map(async t => {
    const result = await db.from("tournament_match_schedule").select("id,match_no,map_name,scheduled_at,notes,status,stage_name").eq("tournament_id",t.id).neq("status","cancelled").order("scheduled_at");
    if (result.error) { console.error(result.error.message); return [t.id, []]; }
    return [t.id, result.data || []];
  }));
  publicSchedulesByTournament = Object.fromEntries(scheduleEntries);
  if (!activeTournamentsCache.some(t => t.id === selectedPublicTournamentId)) {
    selectedPublicTournamentId = activeTournamentsCache[0]?.id || null;
  }
  activeTournament = activeTournamentsCache.find(t => t.id === selectedPublicTournamentId) || null;
  renderTournamentCards();
  renderTournamentLiveBanner();
  return activeTournament;
}

function renderTournamentLiveBanner() {
  const host = $("#liveTournamentStatus");
  if (!host) return;
  const t = activeTournament;
  if (!t?.is_live) { host.innerHTML = ""; return; }
  const stream = safeHttpUrl(t.live_stream_url);
  const embed = youtubeEmbedUrl(stream);
  host.innerHTML = '<div class="tournament-live-banner"><div><span class="live-status is-live">● TOURNAMENT LIVE NOW</span><h3>' + esc(t.tournament_name || "NEXT GEN Tournament") + '</h3><p>Official tournament broadcast is live. Follow all match updates here.</p></div>' + (stream ? '<a class="btn" href="' + esc(stream) + '" target="_blank" rel="noopener noreferrer">Watch Tournament Live ↗</a>' : '<span class="muted small">Broadcast link will be added shortly.</span>') + (embed ? '<div class="live-video tournament-live-video"><iframe src="' + esc(embed) + '" title="NEXT GEN tournament live broadcast" allow="accelerometer; autoplay; encrypted-media; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>' : '') + '</div>';
}

function renderTournamentCards() {
  const host = $("#activeTournamentCards");
  if (!host) return;

  host.innerHTML = activeTournamentsCache.length
    ? activeTournamentsCache.map(t => `
      <div class="active-tournament-item">
        <button type="button"
          class="tournament-card ${t.id === selectedPublicTournamentId ? "selected" : ""}"
          onclick="selectPublicTournament('${t.id}')">
          <span class="tournament-status">ACTIVE</span>
          <span class="tournament-type-tag ${t.is_live === true ? "is-live-type" : ""}">${t.is_live === true ? "LIVE MATCH" : "REGULAR MATCH"}</span>
          <b>${esc(t.tournament_name || "Untitled Tournament")}</b>
          <small>${esc(t.game_mode || "Squad")} • ${esc(t.map_name || "Map not set")} • ${esc(t.total_slots || "—")} slots • ${esc(({daily_scrims:"DAILY SCRIMS",champion_rush:"CHAMPION RUSH",qualifiers:"QUALIFIERS",multi_stage:"MULTI-STAGE"}[t.format_type||"daily_scrims"]))}${t.format_type==="champion_rush"&&Number(t.target_points)>0?" · TARGET "+Number(t.target_points)+" PTS":""}</small>
          <span class="tournament-prize-details"><span><small>ENTRY FEE</small><b>${Number(t.entry_fee || 0) > 0 ? "৳" + esc(t.entry_fee) : "FREE"}</b></span><span><small>PRIZE POOL</small><b>${t.prize_pool ? "৳" + esc(t.prize_pool) : "Not announced"}</b></span></span>
          <span class="tournament-inline-schedule"><small>MATCH SCHEDULE · BANGLADESH TIME</small>${(publicSchedulesByTournament[t.id] || []).length ? (publicSchedulesByTournament[t.id] || []).map(x => '<span class="tournament-inline-match"><b>Match ' + Number(x.match_no) + ' · ' + esc(x.map_name) + '</b><span>' + esc(formatScheduleDate(x.scheduled_at)) + '</span>' + (x.notes ? '<small>' + esc(x.notes) + '</small>' : '') + '</span>').join('') : '<span class="tournament-no-schedule">No schedule added yet</span>'}</span>
          <span class="tournament-open">${t.id === selectedPublicTournamentId ? "Selected tournament" : "Select tournament →"}</span>
        </button>
        <button class="ng-tournament-details-btn" type="button" onclick="openPublicTournamentDetails('${t.id}')">VIEW TOURNAMENT DETAILS <span>↗</span></button>
      </div>
    `).join("")
    : '<p class="empty">There are no active tournaments right now.</p>';
}


window.openPublicTournamentDetails = id => {
  const t=activeTournamentsCache.find(item=>item.id===id);
  if(!t)return;
  const schedules=publicSchedulesByTournament[id]||[];
  document.querySelector("#ngPublicTournamentDetails")?.remove();
  const modal=document.createElement("div");
  modal.id="ngPublicTournamentDetails";
  modal.className="ng-public-detail-overlay";
  const scheduleHtml=schedules.length?schedules.map(s=>'<div class="ng-detail-fixture"><b>'+esc(s.stage_name||"Main Stage")+' · MATCH '+Number(s.match_no)+'</b><span>'+esc(s.map_name)+'</span><small>'+esc(formatScheduleDate(s.scheduled_at))+'</small></div>').join(""):'<p class="muted">Schedule will be announced by the organizer.</p>';
  modal.innerHTML='<section class="ng-public-detail" role="dialog" aria-modal="true" aria-labelledby="ngPublicDetailTitle"><button class="ng-public-detail-close" type="button" aria-label="Close">×</button><div class="ng-public-detail-cover"><img src="ng-logo.webp" alt="NEXT GEN"><span class="ng-public-detail-kicker">NEXT GEN OFFICIAL EVENT</span><span class="ng-public-detail-status">'+(t.is_live?'● LIVE NOW':'REGISTRATION / EVENT')+'</span></div><div class="ng-public-detail-body"><p class="eyebrow">TOURNAMENT OVERVIEW</p><h2 id="ngPublicDetailTitle">'+esc(t.tournament_name||"NEXT GEN Tournament")+'</h2><div class="ng-detail-stats"><div><small>GAME MODE</small><b>'+esc(t.game_mode||"Squad")+'</b></div><div><small>ENTRY FEE</small><b>'+(Number(t.entry_fee||0)?"৳"+esc(t.entry_fee):"FREE")+'</b></div><div><small>PRIZE POOL</small><b>'+(t.prize_pool ? "৳"+esc(t.prize_pool) : "TBA")+'</b></div><div><small>TEAM SLOTS</small><b>'+Number(t.total_slots||0)+'</b></div></div><div class="ng-detail-columns"><section><h3>Maps & schedule</h3><p class="muted">'+esc(t.map_name||"To be announced")+'</p><div class="ng-detail-fixtures">'+scheduleHtml+'</div></section><section><h3>Registration & payment</h3><p class="muted">'+esc(t.payment_instructions||"Follow the registration form instructions.")+'</p><p class="ng-detail-payment">Payment number: <b>'+esc(t.bkash_number||"To be announced")+'</b></p><p class="muted small">Payment verification is handled by the NEXT GEN admin team.</p></section></div><div class="ng-public-detail-actions"><button class="btn" type="button" data-register>REGISTER YOUR TEAM</button><button class="btn btn-outline" type="button" data-standings>VIEW STANDINGS</button></div></div></section>';
  document.body.appendChild(modal);
  const close=()=>modal.remove();
  modal.querySelector(".ng-public-detail-close").onclick=close;
  modal.addEventListener("click",e=>{if(e.target===modal)close();});
  modal.querySelector("[data-register]").onclick=()=>{close();window.selectPublicTournament(id);document.querySelector("#register")?.scrollIntoView({behavior:"smooth"});};
  modal.querySelector("[data-standings]").onclick=()=>{close();window.selectPublicTournament(id);document.querySelector("#standings")?.scrollIntoView({behavior:"smooth"});};
};
window.selectPublicTournament = async id => {
  if (!activeTournamentsCache.some(t => t.id === id)) return;
  selectedPublicTournamentId = id;
  activeTournament = activeTournamentsCache.find(t => t.id === id) || null;
  await loadPublic();
};

async function loadTournaments() {
  const { data, error } = await db
    .from("tournaments")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error.message);
    return [];
  }

  tournamentsCache = data || [];
  return tournamentsCache;
}

async function loadSettings() {
  if (!db) return;

  const tournament = activeTournament;

  if (!tournament) {
    settings = {
      entry_fee: 0,
      bkash_number: "",
      payment_instructions: ""
    };

    $("#entryFeeText").textContent = "No active tournament";

    $("#paymentInstructions").textContent =
      "New tournament details will be announced soon.";

    return;
  }

  settings = tournament;

  // Payment details are required only when the selected tournament has an entry fee.
  const requiresPayment = Number(tournament.entry_fee || 0) > 0;
  const senderField = $('#registrationForm [name="senderNumber"]');
  const trxField = $('#registrationForm [name="trxId"]');
  if (senderField) senderField.required = requiresPayment;
  if (trxField) trxField.required = requiresPayment;

  $("#entryFeeText").textContent =
    `৳${Number(tournament.entry_fee || 0).toLocaleString("en-BD")}`;

  $("#paymentInstructions").textContent =
    `bKash: ${tournament.bkash_number || "Not set"} • ${
      tournament.payment_instructions || ""
    }`;

  // Optional tournament information
  const nameEl = $("#tournamentName");
  if (nameEl) {
    nameEl.textContent = tournament.tournament_name || "";
  }

  const prizeEl = $("#prizePoolText");
  if (prizeEl) {
    prizeEl.textContent = tournament.prize_pool || "";
  }

  const modeEl = $("#gameModeText");
  if (modeEl) {
    modeEl.textContent = tournament.game_mode || "";
  }
}

/* PUBLIC DATA */

async function loadPublic() {
  const setPublicLoadError = message => {
    const text = esc(message || "Unknown error");
    const standings = $("#standingsBody");
    const mvp = $("#mvpBody");
    const teams = $("#teamCards");
    if (standings) standings.innerHTML = '<tr><td colspan="6" class="empty">Public data could not load: ' + text + '</td></tr>';
    if (mvp) mvp.innerHTML = '<tr><td colspan="6" class="empty">Public data could not load: ' + text + '</td></tr>';
    if (teams) teams.innerHTML = '<div class="card empty">Public data could not load: ' + text + '</div>';
    console.error("Public page load failed:", message);
  };

  try {
    if (!db) throw new Error("Supabase configuration/client is unavailable. Check config.js and the Supabase script.");

    await loadActiveTournament();

    if (!activeTournament) {
      teamsCache = [];
      resultsCache = [];
      profileTeamsCache = [];
      profileResultsCache = [];
      renderAll();
      liveSessionsCache = [];
      renderLiveCenter();
      renderTournamentLiveBanner();
      await loadSettings();
      return;
    }

    const tournamentId = activeTournament.id;
    await loadPublicSchedule(tournamentId);

    const [allT, allR] = await Promise.all([
      db.from("teams")
        .select("id,team_name,logo_url,players,status,tournament_id,created_at")
        .eq("tournament_id", tournamentId)
        .eq("status", "approved")
        .order("created_at", { ascending: true }),
      db.from("match_results")
        .select("*")
        .eq("tournament_id", tournamentId)
        .eq("is_published", true)
        .order("created_at", { ascending: false })
    ]);

    if (allT.error) throw new Error("Approved teams query: " + allT.error.message);
    if (allR.error) throw new Error("Published results query: " + allR.error.message);

    teamsCache = allT.data || [];
    resultsCache = (allR.data || []).map(result => ({
      ...result,
      teams: { team_name: teamsCache.find(team => team.id === result.team_id)?.team_name || "Team" }
    }));

    // Profile data is intentionally scoped to this selected tournament as well.
    profileTeamsCache = teamsCache;
    profileResultsCache = resultsCache;

    await loadSettings();
    renderAll();
    await loadLiveCenter(tournamentId);
  } catch (error) {
    setPublicLoadError(error?.message || String(error));
    liveSessionsCache = [];
    renderLiveCenter();
    renderTournamentLiveBanner();
  }
}

/* PUBLIC LIVE REFRESH: approved teams + published results */
let publicResultsRealtimeChannel = null;
let publicResultsRefreshTimer = null;
let publicFallbackRefreshTimer = null;

function schedulePublicRefresh(reason) {
  if (publicResultsRefreshTimer) clearTimeout(publicResultsRefreshTimer);
  publicResultsRefreshTimer = setTimeout(() => {
    publicResultsRefreshTimer = null;
    loadPublic().catch(error => console.error("Could not refresh public data (" + reason + "):", error));
  }, 300);
}

function subscribeToPublicResultChanges() {
  if (!db || publicResultsRealtimeChannel) return;
  publicResultsRealtimeChannel = db
    .channel("public-teams-and-results-live-refresh")
    .on("postgres_changes", { event: "*", schema: "public", table: "match_results" }, () => {
      schedulePublicRefresh("match results");
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "teams" }, payload => {
      const row = payload?.new || payload?.old || {};
      if (!row.status || row.status === "approved" || payload.eventType === "DELETE") {
        schedulePublicRefresh("team approval/registration");
      }
    })
    .subscribe((status, error) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Public live updates unavailable:", error);
      }
    });

  // Fallback if the teams table is not enabled in Supabase Realtime.
  if (!publicFallbackRefreshTimer) {
    publicFallbackRefreshTimer = setInterval(() => {
      if (document.visibilityState === "visible") schedulePublicRefresh("periodic team sync");
    }, 15000);
  }
}
/* STATISTICS */

function aggregate(rows, killPointValue = Number(activeTournament?.kill_point_value ?? 1)) {
  const a = {
    matches: rows.length,
    kills: 0,
    placementPoints: 0,
    points: 0,
    booyah: 0,
    placementTotal: 0,
    avgPlacement: 0,
    winRate: 0
  };

  rows.forEach(r => {
    a.kills += Number(r.team_kills || 0);
    a.placementPoints += Number(r.placement_points || 0);
    a.points += Number(r.placement_points || 0) + Number(r.team_kills || 0) * (Number.isFinite(killPointValue) ? killPointValue : 1);
    a.placementTotal += Number(r.placement || 0);
    if (Number(r.placement) === 1) a.booyah++;
  });

  a.avgPlacement = a.matches
    ? a.placementTotal / a.matches
    : 0;
  a.winRate = a.matches
    ? (a.booyah / a.matches) * 100
    : 0;

  return a;
}

function normalizeIdentity(value) {
  return String(value || "").trim().toLocaleLowerCase();
}
function samePlayer(a,b) {
  const auid=normalizeIdentity(a?.uid||a?.player_uid), buid=normalizeIdentity(b?.uid||b?.player_uid);
  const aname=normalizeIdentity(a?.name||a?.player_name), bname=normalizeIdentity(b?.name||b?.player_name);
  // If both records have UIDs, UID is authoritative; never merge different UIDs by IGN.
  if (auid && buid) return auid === buid;
  // If either record has no UID, fall back to IGN when both names exist.
  return !!aname && !!bname && aname === bname;
}
function buildPlayerStats() {
  const players=[];
  profileTeamsCache.forEach(team=>(team.players||[]).filter(p=>p && (String(p.name||"").trim() || String(p.uid||p.player_uid||"").trim())).forEach(p=>{
    let stat=players.find(x=>samePlayer(x.identity,p));
    if(!stat){const displayName=String(p.name||p.player_name||"").trim();stat={key:"player-"+players.length,identity:{uid:p.uid||p.player_uid||"",name:displayName},name:displayName||"UID "+String(p.uid||p.player_uid),uid:p.uid||p.player_uid||"",photo_url:p.photo_url||null,role:p.role||"Unassigned",teamId:team.id,teamName:team.team_name,teamNames:new Set(),matches:0,kills:0,wins:0,placementTotal:0,matchHistory:[]};players.push(stat);}
    if(team.team_name)stat.teamNames.add(team.team_name);
    if(!stat.uid&&p.uid){stat.uid=p.uid;stat.identity.uid=p.uid;}
    if(!stat.photo_url&&p.photo_url)stat.photo_url=p.photo_url;
  }));
  profileResultsCache.forEach(result=>(result.player_kills||[]).forEach(p=>{
    const stat=players.find(x=>samePlayer(x.identity,p)); if(!stat)return;
    stat.matches++;stat.kills+=Number(p.kills||0);stat.placementTotal+=Number(result.placement||0);
    if(Number(result.placement)===1)stat.wins++;
    stat.matchHistory.push({matchNo:result.match_no,map:result.map_name,placement:result.placement,kills:Number(p.kills||0),teamName:result.teams?.team_name||"",tournamentId:result.tournament_id});
  }));
  return players.sort((a,b)=>b.kills-a.kills||b.wins-a.wins||a.name.localeCompare(b.name));
}
function buildTeamGroups() {
  const groups=[];
  profileTeamsCache.forEach(team=>{
    const name=normalizeIdentity(team.team_name),logo=normalizeIdentity(team.logo_url);
    const matches=groups.filter(g=>(name&&g.names.has(name))||(logo&&g.logos.has(logo)));
    let group=matches.shift();
    if(!group){group={key:"team-group-"+groups.length,primary:team,teams:[],ids:new Set(),names:new Set(),logos:new Set(),roster:[]};groups.push(group);}
    matches.forEach(other=>{
      group.teams.push(...other.teams);
      other.ids.forEach(v=>group.ids.add(v));
      other.names.forEach(v=>group.names.add(v));
      other.logos.forEach(v=>group.logos.add(v));
      other.roster.forEach(p=>{if(!group.roster.some(x=>samePlayer(x,p)))group.roster.push(p);});
      groups.splice(groups.indexOf(other),1);
    });
    group.teams.push(team);group.ids.add(team.id);if(name)group.names.add(name);if(logo)group.logos.add(logo);
    (team.players||[]).filter(p=>p && (String(p.name||"").trim() || String(p.uid||p.player_uid||"").trim())).forEach(p=>{if(!group.roster.some(x=>samePlayer(x,p)))group.roster.push(p);});
  });
  groups.forEach((g,i)=>g.key="team-group-"+i);
  return groups;
}
function getTeamGroupRows(group){return profileResultsCache.filter(r=>group.ids.has(r.team_id));}


function openProfileModal(title, subtitle, imageUrl, content) {
  document.querySelector("#publicProfileModal")?.remove();

  const modal = document.createElement("div");
  modal.id = "publicProfileModal";
  modal.className = "profile-modal";
  modal.innerHTML = `
    <div class="profile-overlay">
      <section class="profile-dialog" role="dialog" aria-modal="true">
        <button class="profile-close" type="button" aria-label="Close">&times;</button>
        <header class="profile-header">
          <img src="${esc(imageUrl || placeholder())}" alt="">
          <div><p class="eyebrow">FF TOURNAMENT HUB</p><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div>
        </header>
        <div class="profile-content">${content}</div>
      </section>
    </div>
  `;

  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector(".profile-close").onclick = close;
  modal.querySelector(".profile-overlay").onclick = e => {
    if (e.target.classList.contains("profile-overlay")) close();
  };
  modal.querySelector("img").onerror = e => {
    e.currentTarget.src = placeholder();
  };
}

window.showTeamProfile = key => {
  const group=buildTeamGroups().find(g=>g.key===key || g.ids.has(key));if(!group)return;
  const team=group.primary,rows=getTeamGroupRows(group),stats=aggregate(rows);
  const history=rows.map(r=>`<div class="profile-history-row"><b>${esc(r.teams?.team_name||team.team_name)} · Match ${esc(r.match_no)}</b><span>${esc(r.map_name||"—")}</span><span>Position #${esc(r.placement??"—")}</span><strong>${Number(r.team_kills||0)} kills</strong></div>`).join("");
  const roster=group.roster.map(p=>`<div class="profile-roster-item"><img src="${esc(p.photo_url||placeholder())}" alt=""><div><b>${esc(p.name||"UID "+(p.uid||p.player_uid||""))}</b><small>${(p.uid||p.player_uid)?"UID: "+esc(p.uid||p.player_uid)+" · ":""}${esc(p.role||"Unassigned")}</small></div></div>`).join("");
  openProfileModal(team.team_name,"Combined team profile · all tournaments",team.logo_url,`
    <div class="profile-stat-grid">
      <div><small>Matches</small><b>${stats.matches}</b></div><div><small>Wins / Booyah</small><b>${stats.booyah}</b></div>
      <div><small>Other placements</small><b>${Math.max(0,stats.matches-stats.booyah)}</b></div><div><small>Total kills</small><b>${stats.kills}</b></div>
      <div><small>Win rate</small><b>${stats.winRate.toFixed(1)}%</b></div><div><small>Average position</small><b>${stats.matches?stats.avgPlacement.toFixed(2):"—"}</b></div>
      <div><small>Total points</small><b>${stats.points}</b></div><div><small>Unique players</small><b>${group.roster.length}</b></div>
    </div><h3>Team Roster</h3><div class="profile-roster">${roster||"<p>No roster details.</p>"}</div>
    <h3>All Tournament Match History</h3><div class="profile-history">${history||"<p>No match results recorded yet.</p>"}</div>`);
};

window.showPlayerProfile = key => {
  const player = buildPlayerStats().find(p => p.key === key);
  if (!player) return;

  const avgKills = player.matches ? player.kills / player.matches : 0;
  const avgPosition = player.matches ? player.placementTotal / player.matches : 0;
  const history = player.matchHistory.map(m => `
    <div class="profile-history-row">
      <b>Match ${esc(m.matchNo)}</b>
      <span>${esc(m.map || "—")}</span>
      <span>Position #${esc(m.placement ?? "—")}</span>
      <strong>${m.kills} kills</strong>
    </div>
  `).join("");

  openProfileModal(player.name || "UID "+player.uid, `${[...player.teamNames].join(" / ")} • ${player.role}${player.uid ? " • UID " + player.uid : ""}`, player.photo_url, `
    <div class="profile-stat-grid">
      <div><small>Matches played</small><b>${player.matches}</b></div>
      <div><small>Total kills</small><b>${player.kills}</b></div>
      <div><small>Average kills / match</small><b>${avgKills.toFixed(2)}</b></div>
      <div><small>Wins / Booyah</small><b>${player.wins}</b></div>
      <div><small>Average team position</small><b>${player.matches ? avgPosition.toFixed(2) : "—"}</b></div>
      <div><small>Team</small><b>${esc(player.teamName)}</b></div>
    </div>
    <h3>Match History</h3>
    <div class="profile-history">${history || "<p>No player match stats recorded yet.</p>"}</div>
  `);
};

function renderAll() {
  const publicMatchHost = $("#publicMatchResults");
  if (publicMatchHost) {
    const groups = new Map();
    resultsCache.forEach(result => {
      const key = String(result.match_no) + "::" + String(result.map_name);
      if (!groups.has(key)) groups.set(key,{matchNo:Number(result.match_no),mapName:result.map_name,rows:[]});
      groups.get(key).rows.push(result);
    });
    const orderedGroups = [...groups.values()].sort((x,y)=>x.matchNo-y.matchNo||x.mapName.localeCompare(y.mapName));
    publicMatchHost.innerHTML = orderedGroups.length ? orderedGroups.map(group => {
      const rows=[...group.rows].sort((x,y)=>Number(x.placement)-Number(y.placement)||Number(y.team_kills)-Number(x.team_kills));
      return '<article class="ng-public-match-card"><header><div><p class="eyebrow">OFFICIAL RESULTS</p><h3>MATCH '+group.matchNo+'</h3></div><span class="ng-public-match-map">'+esc(group.mapName)+'</span></header><div class="ng-public-match-table"><table><thead><tr><th>RANK</th><th>TEAM</th><th>PLACE</th><th>KILLS</th><th>POINTS</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr><td class="ng-public-rank">'+(i+1)+'</td><td><button class="table-profile-link" onclick="showTeamProfile(\''+esc(r.team_id)+'\')">'+esc(r.teams?.team_name||"Team")+'</button></td><td>'+Number(r.placement)+'</td><td>'+Number(r.team_kills)+'</td><td><b>'+ (Number(r.placement_points||0)+Number(r.team_kills||0))+'</b></td></tr>').join("")+'</tbody></table></div><footer><span>'+rows.length+' teams scored</span><span>Published by NEXT GEN</span></footer></article>';
    }).join("") : '<div class="card empty">No published match results yet. Official results will appear here after the organizer publishes a match.</div>';
  }

  const stats = teamsCache.map(t => ({
    team: t,
    ...aggregate(resultsCache.filter(r => r.team_id === t.id))
  })).sort((a, b) => b.points - a.points || b.kills - a.kills);

  $("#standingsBody").innerHTML = stats.length
    ? stats.map((s, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><button class="table-profile-link standings-team-cell" onclick="showTeamProfile('${s.team.id}')">${s.team.logo_url ? '<img class="standings-team-logo" src="' + safeImage(s.team.logo_url) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">' : ''}<span>${esc(s.team.team_name)}${i === 0 && s.matches > 0 ? '<span class="standings-champion-crown">👑</span>' : ''}</span></button></td>
        <td>${s.booyah}</td>
        <td>${s.kills}</td>
        <td>${s.placementPoints}</td>
        <td><b>${s.points}</b></td>
      </tr>
    `).join("")
    : '<tr><td colspan="6" class="empty">No match results published yet.</td></tr>';

  const players = buildPlayerStats();
  const mvp = players.filter(p => p.matches > 0)
    .sort((a, b) => b.kills - a.kills ||
      (b.kills / Math.max(1, b.matches)) - (a.kills / Math.max(1, a.matches)) ||
      a.name.localeCompare(b.name));
  const mvpRank = (player, index) => {
    if (index === 0) return 1;
    const previous = mvp[index - 1];
    const tied = player.kills === previous.kills &&
      (player.kills / Math.max(1, player.matches)) ===
      (previous.kills / Math.max(1, previous.matches));
    return tied ? mvpRank(previous, index - 1) : index + 1;
  };

  $("#mvpBody").innerHTML = mvp.length
    ? mvp.map((p, i) => {
      const isMVP = p.kills === mvp[0].kills &&
        (p.kills / Math.max(1, p.matches)) ===
        (mvp[0].kills / Math.max(1, mvp[0].matches));
      return `
      <tr>
        <td>${mvpRank(p, i)}</td>
        <td><button class="table-profile-link mvp-player-cell" onclick="showPlayerProfile('${esc(p.key)}')">${p.photo_url ? '<img class="mvp-player-photo" src="' + safeImage(p.photo_url) + '" alt="" loading="lazy">' : ''}<span>${esc(p.name)}</span>${isMVP ? '<strong class="mvp-tie-label">MVP</strong>' : ''}</button></td>
        <td>${esc(p.teamName)}</td>
        <td>${p.matches}</td>
        <td>${p.kills}</td>
        <td>${(p.kills / Math.max(1, p.matches)).toFixed(2)}</td>
      </tr>`;
    }).join("")
    : '<tr><td colspan="6" class="empty">No player stats yet.</td></tr>';

  const teamProfileCards=$("#teamCards");
  if(teamProfileCards){
    const groups=buildTeamGroups();
    teamProfileCards.innerHTML=groups.length?groups.map(group=>{
      const stats=aggregate(getTeamGroupRows(group)),team=group.primary;
      return `<button type="button" class="team-profile-card" onclick="showTeamProfile('${group.key}')">
        <img src="${esc(team.logo_url||placeholder())}" alt="">
        <div class="team-profile-info"><b>${esc(team.team_name)}</b>
          <small>${group.teams.length} registrations merged · ${group.roster.length} players</small>
          <div class="profile-card-stats"><span>${stats.matches} Matches</span><span>${stats.kills} Kills</span><span>${stats.booyah} Wins</span></div>
          <small>Avg. position: ${stats.matches?stats.avgPlacement.toFixed(2):"—"} · Win rate: ${stats.winRate.toFixed(1)}%</small>
        </div></button>`;
    }).join(""):'<div class="card empty">Team profiles will appear after teams are approved.</div>';
  }

  const playerCards = $("#playerCards");
  if (playerCards) {
    playerCards.innerHTML = players.length
      ? players.map(p => `
        <button type="button" class="player-profile-card" onclick="showPlayerProfile('${esc(p.key)}')">
          <img src="${esc(p.photo_url || placeholder())}" alt="">
          <div class="player-profile-info">
            <b>${esc(p.name || "UID "+p.uid)}</b>
            <small>${esc(p.teamName)} • ${esc(p.role)}${p.uid ? " • UID "+esc(p.uid) : ""}</small>
            <div class="profile-card-stats"><span>${p.matches} Matches</span><span>${p.kills} Kills</span><span>${p.wins} Wins</span></div>
            <small>Avg. kills: ${(p.kills / Math.max(1, p.matches)).toFixed(2)}</small>
          </div>
        </button>
      `).join("")
      : '<div class="card empty">Players will appear here after teams are approved.</div>';
  }

  renderMap();
}


let pdfLibraryPromise = null;
async function loadPdfLibrary() {
  if (window.jspdf?.jsPDF) return window.jspdf.jsPDF;
  if (pdfLibraryPromise) return pdfLibraryPromise;

  pdfLibraryPromise = (async () => {
    const sources = [
      "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js",
      "https://unpkg.com/jspdf@2.5.2/dist/jspdf.umd.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"
    ];
    let lastError = null;

    for (const src of sources) {
      if (window.jspdf?.jsPDF) return window.jspdf.jsPDF;
      try {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = src;
          script.async = true;
          script.crossOrigin = "anonymous";
          script.onload = () => window.jspdf?.jsPDF
            ? resolve()
            : reject(new Error("PDF library loaded but did not initialize."));
          script.onerror = () => {
            script.remove();
            reject(new Error("Could not load PDF library from " + new URL(src).hostname));
          };
          document.head.appendChild(script);
        });
        if (window.jspdf?.jsPDF) return window.jspdf.jsPDF;
      } catch (error) {
        lastError = error;
        console.warn("PDF CDN unavailable:", src, error);
      }
    }

    throw new Error(
      "PDF generator could not be reached from the available CDNs. Please retry in a moment or check whether your browser/network blocks external scripts." +
      (lastError?.message ? " (" + lastError.message + ")" : "")
    );
  })();

  try {
    return await pdfLibraryPromise;
  } catch (error) {
    pdfLibraryPromise = null;
    throw error;
  }
}
function pdfText(doc, value, x, y, maxWidth) {
  const text = String(value ?? "—");
  return doc.splitTextToSize(text, maxWidth);
}
async function loadHtml2Canvas() {
  if (window.html2canvas) return window.html2canvas;
  if (window.html2CanvasPromise) return window.html2CanvasPromise;
  window.html2CanvasPromise = (async () => {
    const sources = [
      "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"
    ];
    for (const src of sources) {
      try {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = src;
          script.async = true;
          script.crossOrigin = "anonymous";
          script.onload = () => window.html2canvas ? resolve() : reject(new Error("Screenshot library did not initialize."));
          script.onerror = () => { script.remove(); reject(new Error("Could not load screenshot library.")); };
          document.head.appendChild(script);
        });
        if (window.html2canvas) return window.html2canvas;
      } catch (error) { console.warn("Screenshot library CDN unavailable:", src, error); }
    }
    throw new Error("Could not load the page-to-PDF renderer. Please try again.");
  })();
  return window.html2CanvasPromise;
}

async function createOverallVisualPdf(mobilePdfWindow = null) {
  const section = document.querySelector("#standings");
  if (!section) throw new Error("Overall Point Table section was not found.");
  const html2canvas = await loadHtml2Canvas();
  const JsPDF = await loadPdfLibrary();
  if (document.fonts?.ready) await document.fonts.ready;

  // Export the actual page section so its real styling and team logos are retained.
  const canvas = await html2canvas(section, {
    backgroundColor: getComputedStyle(document.body).backgroundColor || "#10131d",
    scale: Math.min(2, (window.devicePixelRatio || 1) * 1.5),
    useCORS: true,
    allowTaint: false,
    logging: false,
    scrollX: 0,
    scrollY: -window.scrollY,
    onclone: clonedDocument => {
      // Keep the PDF image focused on the leaderboard, not the webpage controls.
      clonedDocument.querySelectorAll("#standings .leaderboard-download, #standings .section-actions")
        .forEach(element => { element.style.display = "none"; });
    }
  });

  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 5;
  const maxWidth = pageWidth - margin * 2;
  const maxHeight = pageHeight - margin * 2;
  const ratio = Math.min(maxWidth / canvas.width, maxHeight / canvas.height);
  const width = canvas.width * ratio;
  const height = canvas.height * ratio;
  const x = (pageWidth - width) / 2;
  const y = (pageHeight - height) / 2;
  doc.addImage(canvas.toDataURL("image/png"), "PNG", x, y, width, height, undefined, "FAST");

  if (mobilePdfWindow && !mobilePdfWindow.closed) {
    const pdfUrl = URL.createObjectURL(doc.output("blob"));
    mobilePdfWindow.location.replace(pdfUrl);
    setTimeout(() => URL.revokeObjectURL(pdfUrl), 120000);
  } else {
    doc.save("NEXT-GEN-Overall-Leaderboard.pdf");
  }
}

async function createLeaderboardPdf(kind, mobilePdfWindow = null) {
  const isMvp = kind === "mvp";
  const tournamentName = activeTournament?.tournament_name || "NEXT GEN Tournament";
  const doc = new (await loadPdfLibrary())({
    orientation: isMvp ? "portrait" : "landscape",
    unit: "mm",
    format: "a4"
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const rows = isMvp
    ? buildPlayerStats().filter(p => p.matches > 0).sort((a, b) =>
        b.kills - a.kills ||
        (b.kills / Math.max(1, b.matches)) - (a.kills / Math.max(1, a.matches)) ||
        a.name.localeCompare(b.name))
    : teamsCache.map(team => ({
        team,
        ...aggregate(resultsCache.filter(result => result.team_id === team.id))
      })).sort((a, b) => b.points - a.points || b.kills - a.kills);
  const headers = isMvp
    ? ["RANK", "PLAYER", "TEAM", "MATCHES", "KILLS", "AVG KILLS"]
    : ["RANK", "TEAM", "BOOYAH", "KILLS", "PLACEMENT PTS", "TOTAL PTS", "MATCHES"];
  const widths = isMvp ? [13, 43, 43, 22, 20, 28] : [15, 70, 25, 25, 38, 32, 25];
  const tableWidth = widths.reduce((sum, width) => sum + width, 0);
  const left = Math.max(margin, (pageWidth - tableWidth) / 2);
  const title = isMvp ? "MVP LEADERBOARD" : "OVERALL POINT TABLE";
  const subtitle = isMvp
    ? "Ranked by total kills, then average kills per match (K/D). Equal kills and K/D share MVP rank."
    : "Team standings · Placement points + kill points";
  let y = 12;

  const drawHeader = () => {
    doc.setFillColor(13, 20, 34);
    doc.rect(0, 0, pageWidth, 43, "F");
    doc.setFillColor(55, 169, 255);
    doc.rect(0, 43, pageWidth, 2, "F");
    doc.setTextColor(55, 169, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("NEXT GEN ESPORTS", margin, 13);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(19);
    doc.text(title, margin, 24);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(220, 226, 237);
    doc.text(doc.splitTextToSize(tournamentName, pageWidth - margin * 2), margin, 32);
    doc.setFontSize(7.5);
    doc.text(subtitle, margin, 39);
    doc.setTextColor(45, 55, 72);
    doc.setFontSize(8);
    doc.text("Generated " + new Date().toLocaleString(), pageWidth - margin, 13, { align: "right" });
    y = 54;
    drawTableHead();
  };
  const drawTableHead = () => {
    doc.setFillColor(33, 45, 65);
    doc.roundedRect(left, y, tableWidth, 10, 1.5, 1.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    let x = left;
    headers.forEach((header, i) => {
      doc.text(header, x + 2, y + 6.5);
      x += widths[i];
    });
    y += 12;
  };
  drawHeader();

  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    const tied = isMvp && previous &&
      row.kills === previous.kills &&
      (row.kills / Math.max(1, row.matches)) ===
      (previous.kills / Math.max(1, previous.matches));
    const rank = isMvp
      ? (index === 0 ? 1 : tied ? (function findRank(i) {
          if (i === 0) return 1;
          const p = rows[i - 1];
          return row.kills === p.kills &&
            row.kills / Math.max(1, row.matches) === p.kills / Math.max(1, p.matches)
            ? findRank(i - 1) : i + 1;
        })(index) : index + 1)
      : index + 1;
    const values = isMvp
      ? [rank, row.name + (rank === 1 ? "  (MVP)" : ""), row.teamName, row.matches, row.kills, (row.kills / Math.max(1, row.matches)).toFixed(2)]
      : [rank, row.team.team_name, row.booyah, row.kills, row.placementPoints, row.points, row.matches];
    const wrapped = values.map((value, i) => pdfText(doc, value, 0, 0, widths[i] - 4));
    const rowHeight = Math.max(9, ...wrapped.map(lines => lines.length * 3.6 + 4));
    if (y + rowHeight > pageHeight - 15) {
      doc.addPage();
      y = 16;
      drawTableHead();
    }
    if (index % 2 === 0) {
      doc.setFillColor(241, 245, 249);
      doc.rect(left, y - 1, tableWidth, rowHeight, "F");
    }
    if (isMvp && rank === 1) {
      doc.setFillColor(237, 248, 210);
      doc.rect(left, y - 1, tableWidth, rowHeight, "F");
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(32, 41, 56);
    let x = left;
    values.forEach((value, i) => {
      doc.text(wrapped[i], x + 2, y + 4);
      x += widths[i];
    });
    y += rowHeight;
  });

  if (!rows.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 110, 125);
    doc.text("No published leaderboard data available yet.", left + 2, y + 8);
  }
  const pages = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFontSize(7);
    doc.setTextColor(120, 130, 145);
    doc.text("NEXT GEN ESPORTS  •  Official Tournament Statistics", margin, pageHeight - 7);
    doc.text(page + " / " + pages, pageWidth - margin, pageHeight - 7, { align: "right" });
  }
  const fileName = isMvp ? "NEXT-GEN-MVP-Leaderboard.pdf" : "NEXT-GEN-Overall-Leaderboard.pdf";
  if (mobilePdfWindow && !mobilePdfWindow.closed) {
    const pdfBlob = doc.output("blob");
    const pdfUrl = URL.createObjectURL(pdfBlob);
    mobilePdfWindow.location.replace(pdfUrl);
    setTimeout(() => URL.revokeObjectURL(pdfUrl), 120000);
  } else {
    doc.save(fileName);
  }
}
function openPdfExport(kind) {
  // Mobile Safari may block a download started after asynchronous PDF generation.
  // Open a blank tab synchronously inside the tap, then navigate it to the finished PDF.
  const isMobileBrowser = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const mobilePdfWindow = isMobileBrowser ? window.open("about:blank", "_blank") : null;

  if (isMobileBrowser && !mobilePdfWindow) {
    alert("Please allow pop-ups for this website, then tap Download PDF again.");
    return;
  }

  const exportTask = kind === "overall"
    ? createOverallVisualPdf(mobilePdfWindow)
    : createLeaderboardPdf(kind, mobilePdfWindow);
  exportTask.catch(error => {
    console.error("Leaderboard PDF export failed:", error);
    if (mobilePdfWindow && !mobilePdfWindow.closed) mobilePdfWindow.close();
    alert(error.message || "Could not create leaderboard PDF.");
  });
}
function exportPublicLeaderboard() {
  openPdfExport("overall");
}
function exportPublicMvp() {
  openPdfExport("mvp");
}

function renderMap() {
  const map = $("#mapSelect").value;

  const rows = resultsCache.filter(
    r => map === "All" || r.map_name === map
  );

  const ids = [...new Set(rows.map(r => r.team_id))];

  const stats = ids.map(id => ({
    id,
    name: rows.find(r => r.team_id === id)?.teams?.team_name || "Team",
    ...aggregate(rows.filter(r => r.team_id === id))
  })).sort((a, b) => b.points - a.points || b.kills - a.kills);

  $("#mapStatsBody").innerHTML = stats.length
    ? stats.map((s, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><b>${esc(s.name)}</b></td>
        <td>${s.matches}</td>
        <td>${s.kills}</td>
        <td>${s.booyah}</td>
        <td><b>${s.points}</b></td>
      </tr>
    `).join("")
    : '<tr><td colspan="6" class="empty">No results for this map.</td></tr>';
}

/* TEAM REGISTRATION */

$("#registrationForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!ready()) return;

  const f = e.currentTarget;
  const fd = new FormData(f);
  const btn = f.querySelector('button[type="submit"]');

  btn.disabled = true;
  msg($("#registrationMsg"), "Submitting registration…");

  try {
    await loadActiveTournament();

    if (!activeTournament) {
      throw new Error("No active tournament is available.");
    }

    const selectedIGLs = Array.from({ length: 5 }, (_, i) => String(fd.get("role" + (i + 1)) || "")).filter(role => role === "IGL");
    if (selectedIGLs.length > 1) throw new Error("Only one player in the squad can be IGL.");
    for (let i = 1; i <= 5; i++) {
      if (String(fd.get("role" + i) || "") === "IGL" && !String(fd.get("secondaryRole" + i) || "")) throw new Error("Please select a secondary role for the IGL.");
    }

    const rosterNames = Array.from({ length: 4 }, (_, i) => String(fd.get("player" + (i + 1)) || "").trim().toLocaleLowerCase()).filter(Boolean);
    if (new Set(rosterNames).size !== rosterNames.length) {
      throw new Error("Each main player must have a different in-game name.");
    }
    const rosterUids = Array.from({ length: 5 }, (_, i) => String(fd.get("uid" + (i + 1)) || "").trim()).filter(Boolean);
    if (new Set(rosterUids.map(uid => uid.toLocaleLowerCase())).size !== rosterUids.length) {
      throw new Error("The same player UID cannot be entered more than once.");
    }

    const players = [];

    for (let i = 1; i <= 5; i++) {
      const name = String(fd.get("player" + i) || "").trim();
      const file = fd.get("photo" + i);

      const uid = String(fd.get("uid" + i) || "").trim();
      if (name || uid) {
        const photo = await uploadImage(
          file,
          `players/${Date.now()}-${i}`
        );

        players.push({
          name,
          uid,
          photo_url: photo,
          role: String(fd.get("role" + i) || "Unassigned") === "IGL"
            ? "IGL + " + String(fd.get("secondaryRole" + i) || "")
            : String(fd.get("role" + i) || "Unassigned")
        });
      }
    }

    const logo = await uploadImage(
      fd.get("logo"),
      `logos/${Date.now()}`
    );

    const payload = {
      tournament_id: activeTournament.id,
      team_name: String(fd.get("teamName")).trim(),
      captain_name: String(fd.get("captain")).trim(),
      whatsapp: String(fd.get("whatsapp")).trim(),
      logo_url: logo,
      players,
      payment_sender: String(fd.get("senderNumber") || "").trim(),
      payment_trxid: String(fd.get("trxId") || "").trim(),
      notes: String(fd.get("notes") || "").trim(),
      status: "pending",
      payment_status: "pending"
    };

    const { error } = await db.from("teams").insert(payload);

    if (error) throw error;

    f.reset();

    msg(
      $("#registrationMsg"),
      "Registration submitted! Your team and payment are pending admin verification."
    );

  } catch (err) {
    console.error(err);
    msg($("#registrationMsg"), err.message || "Registration failed.", true);
  } finally {
    btn.disabled = false;
  }
});

/* ADMIN LOGIN */

$("#mapSelect").addEventListener("change", renderMap);
$("#downloadLeaderboard")?.addEventListener("click", exportPublicLeaderboard);
$("#downloadMvp")?.addEventListener("click", exportPublicMvp);

$("#adminOpen").onclick = () =>
  $("#adminModal").classList.remove("hidden");

$("#adminClose")?.addEventListener("click", () =>
  $("#adminModal")?.classList.add("hidden"));

$$(".admin-tabs button").forEach(b => {
  b.onclick = () => {
    $$(".admin-tabs button").forEach(x => x.classList.remove("active"));
    b.classList.add("active");

    $$(".admin-tab").forEach(x => x.classList.add("hidden"));
    $("#" + b.dataset.tab).classList.remove("hidden");
    if (b.dataset.tab === "deletedResultsTab") loadDeletedResults();
    if (b.dataset.tab === "eventManagerTab") { loadAdminSchedule(); }
    if (b.dataset.tab === "activityTab") loadTournamentActivity();
    if (b.dataset.tab === "roomDirectorTab") loadTournamentRoomDirector();
    if (b.dataset.tab === "statsTab") loadTournamentInsights();
    if (b.dataset.tab === "posterTab") loadTournamentPosterStudio();
  };
});

$("#showForgotPassword")?.addEventListener("click", () => {
  $("#loginForm").classList.add("hidden");
  $("#forgotPasswordForm")?.classList.remove("hidden");
  msg($("#loginMsg"), "");
});
$("#backToAdminLogin")?.addEventListener("click", () => {
  $("#forgotPasswordForm")?.classList.add("hidden");
  $("#loginForm").classList.remove("hidden");
  msg($("#forgotPasswordMsg"), "");
});

$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!ready()) return;

  const fd = new FormData(e.currentTarget);
  msg($("#loginMsg"), "Signing in…");

  const { error } = await db.auth.signInWithPassword({
    email: fd.get("email"),
    password: fd.get("password")
  });

  if (error) {
    msg($("#loginMsg"), error.message, true);
    return;
  }

  await showAdmin();
});

$("#forgotPasswordForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  if (!ready()) return;
  const email = String(new FormData(e.currentTarget).get("email") || "").trim();
  if (!email) {
    msg($("#forgotPasswordMsg"), "Enter the email address for your admin account.", true);
    return;
  }
  const button = e.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  msg($("#forgotPasswordMsg"), "Sending recovery email…");
  try {
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    if (error) throw error;
    msg($("#forgotPasswordMsg"), "If an account exists for that address, a password recovery email has been sent. Check your inbox and spam folder.");
  } catch (error) {
    msg($("#forgotPasswordMsg"), "Could not send recovery email: " + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
});

$("#newAdminPasswordForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  if (!ready()) return;
  const fd = new FormData(e.currentTarget);
  const password = String(fd.get("newPassword") || "");
  const confirm = String(fd.get("confirmPassword") || "");
  if (password.length < 8) {
    msg($("#newAdminPasswordMsg"), "Use at least 8 characters for the new password.", true);
    return;
  }
  if (password !== confirm) {
    msg($("#newAdminPasswordMsg"), "The passwords do not match.", true);
    return;
  }
  const button = e.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  msg($("#newAdminPasswordMsg"), "Updating password…");
  try {
    const { error } = await db.auth.updateUser({ password });
    if (error) throw error;
    e.currentTarget.reset();
    $("#newAdminPasswordForm").classList.add("hidden");
    $("#adminLogin").classList.remove("hidden");
    msg($("#loginMsg"), "Password updated. Sign in with your new password.");
  } catch (error) {
    msg($("#newAdminPasswordMsg"), "Could not update password: " + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
});

async function isAdmin() {
  const { data: { user }, error: userError } = await db.auth.getUser();
  if (userError) throw userError;
  if (!user) return false;

  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) throw error;
  return !!data;
}

async function showAdmin() {
  let authorized;
  try {
    authorized = await isAdmin();
  } catch (error) {
    // Do not destroy a valid Supabase session when the admin check temporarily fails.
    msg($("#loginMsg"), "Could not verify admin access: " + (error?.message || String(error)) + ". Your session is still active; retry after refreshing.", true);
    return;
  }

  if (!authorized) {
    // Keep the authenticated session intact; an authorization mismatch must not erase login state.
    msg($("#loginMsg"), "This account is not registered as an admin. Your login session has been kept.", true);
    return;
  }

  $("#adminLogin").classList.add("hidden");
  $("#adminPanel").classList.remove("hidden");
  document.body.classList.add("organizer-authenticated");
  const accountLabel = document.querySelector("#organizerAccountLabel");
  if (accountLabel) { const u=(await db.auth.getUser()).data.user; const p=getOrganizerProfile(u); window.ngOrganizerProfile=p; accountLabel.textContent=(u?.email||"Organizer")+(p.organization_name?" · "+p.organization_name:""); }

  await loadAdmin();
  renderOrganizerProfile();
  const profile=(await db.auth.getUser()).data.user?.user_metadata?.ng_organizer_profile;
  if(!profile?.organization_name) document.querySelector('[data-tab="organizerProfileTab"]')?.click();
}



/* ORGANIZER PROFILE + LEAGUE ONBOARDING */
const NG_PROFILE_DEFAULTS = {
  organization_name:"", organizer_name:"", country:"Bangladesh", city:"",
  bio:"", logo_url:"", league_format:"League", game_mode:"Squad",
  team_slots:12, booyah_points:12, kill_points:1, placement_points:[9,6,5,4,3,2,1,0],
  map_rotation:["Bermuda","Purgatory","Kalahari","NexTerra"]
};
function getOrganizerProfile(user){
  return {...NG_PROFILE_DEFAULTS,...(user?.user_metadata?.ng_organizer_profile||{})};
}
function renderOrganizerProfile(){
  const host=$("#organizerProfileContent");
  if(!host)return;
  db.auth.getUser().then(({data})=>{
    const p=getOrganizerProfile(data.user);
    host.innerHTML=`
      <div class="ng-profile-intro"><p class="eyebrow">ORGANIZER IDENTITY · LEAGUE CONFIGURATION</p><h2>Set up your organizer workspace</h2><p class="muted">Create your organizer identity and define the default competition format, scoring and map rotation. These settings are saved to your signed-in organizer account.</p><div class="ng-profile-steps"><span class="active">01 Identity</span><span>02 League format</span><span>03 Points</span><span>04 Map rotation</span><span>05 Review</span></div></div>
      <form id="ngOrganizerProfileForm" class="ng-profile-form">
        <section class="ng-profile-step" data-profile-step="0"><p class="eyebrow">STEP 01 / IDENTITY</p><h3>Organizer identity</h3><div class="form-grid compact">
          <label>Organization / league name<input name="organization_name" required maxlength="80" value="${esc(p.organization_name)}" placeholder="NEXT GEN ESPORTS"></label>
          <label>Organizer name<input name="organizer_name" required maxlength="80" value="${esc(p.organizer_name)}" placeholder="Your display name"></label>
          <label>Country<input name="country" value="${esc(p.country)}" required></label><label>City<input name="city" value="${esc(p.city)}" placeholder="e.g. Sylhet"></label>
          <label class="full">Short description<textarea name="bio" rows="3" maxlength="300" placeholder="Tell players about your league…">${esc(p.bio)}</textarea></label>
          <label class="full">Organization logo<input name="logo" type="file" accept="image/png,image/jpeg,image/webp"><small class="muted">JPG, PNG or WebP · up to 5 MB. ${p.logo_url?'A logo is already saved.':''}</small></label>
        </div></section>
        <section class="ng-profile-step hidden" data-profile-step="1"><p class="eyebrow">STEP 02 / LEAGUE FORMAT</p><h3>Competition format</h3><div class="form-grid compact">
          <label>League format<select name="league_format"><option value="League" ${p.league_format==="League"?"selected":""}>League</option><option value="Tournament" ${p.league_format==="Tournament"?"selected":""}>Tournament</option><option value="Scrim Series" ${p.league_format==="Scrim Series"?"selected":""}>Scrim Series</option></select></label>
          <label>Game mode<select name="game_mode"><option ${p.game_mode==="Solo"?"selected":""}>Solo</option><option ${p.game_mode==="Duo"?"selected":""}>Duo</option><option ${p.game_mode==="Squad"?"selected":""}>Squad</option></select></label>
          <label>Default team slots<input name="team_slots" type="number" min="2" max="100" required value="${Number(p.team_slots)||12}"></label>
        </div></section>
        <section class="ng-profile-step hidden" data-profile-step="2"><p class="eyebrow">STEP 03 / POINT SYSTEM</p><h3>Scoring rules</h3><p class="muted">Set the default scoring template used when preparing a new competition. You can still edit tournament scoring separately.</p><div class="form-grid compact">
          <label>Booyah points<input name="booyah_points" type="number" min="0" max="100" required value="${p.booyah_points}"></label>
          <label>Points per kill<input name="kill_points" type="number" min="0" max="20" step="0.5" required value="${p.kill_points}"></label>
          <label class="full">Placement points (1st to 8th, comma-separated)<input name="placement_points" required value="${(p.placement_points||[]).join(",")}" placeholder="9,6,5,4,3,2,1,0"></label>
        </div></section>
        <section class="ng-profile-step hidden" data-profile-step="3"><p class="eyebrow">STEP 04 / MAP ROTATION</p><h3>Choose your map pool</h3><p class="muted">Select the maps that your competitions may use.</p><div class="ng-map-picks">${["Bermuda","Purgatory","Kalahari","Alpine","NexTerra","Solara"].map(m=>`<label><input type="checkbox" name="map_rotation" value="${m}" ${p.map_rotation.includes(m)?"checked":""}><span>${m}</span></label>`).join("")}</div></section>
        <section class="ng-profile-step hidden" data-profile-step="4"><p class="eyebrow">STEP 05 / REVIEW</p><h3>Review organizer setup</h3><div id="ngProfileReview" class="ng-profile-review"></div><p class="muted small">Saving updates your organizer account profile. It does not publish a tournament or change existing match results.</p></section>
        <div class="ng-profile-actions"><button type="button" id="ngProfileBack" class="btn btn-outline" disabled>Back</button><span id="ngProfileStepLabel">Step 1 of 5</span><button type="button" id="ngProfileNext" class="btn">Continue</button><button type="submit" id="ngProfileSave" class="btn hidden">Save organizer profile</button></div>
        <p id="ngProfileMsg" class="form-msg" aria-live="polite"></p>
      </form>`;
    let step=0;
    const form=$("#ngOrganizerProfileForm"), steps=[...form.querySelectorAll("[data-profile-step]")], nav=[...host.querySelectorAll(".ng-profile-steps span")];
    const show=()=>{steps.forEach((el,i)=>el.classList.toggle("hidden",i!==step));nav.forEach((el,i)=>el.classList.toggle("active",i<=step));$("#ngProfileBack").disabled=step===0;$("#ngProfileNext").classList.toggle("hidden",step===4);$("#ngProfileSave").classList.toggle("hidden",step!==4);$("#ngProfileStepLabel").textContent="Step "+(step+1)+" of 5";if(step===4)review();};
    const review=()=>{const f=new FormData(form);$("#ngProfileReview").innerHTML=`<dl><dt>Organization</dt><dd>${esc(f.get("organization_name"))}</dd><dt>Organizer</dt><dd>${esc(f.get("organizer_name"))}</dd><dt>Format</dt><dd>${esc(f.get("league_format"))} · ${esc(f.get("game_mode"))}</dd><dt>Team slots</dt><dd>${esc(f.get("team_slots"))}</dd><dt>Scoring</dt><dd>${esc(f.get("booyah_points"))} Booyah · ${esc(f.get("kill_points"))} per kill</dd><dt>Maps</dt><dd>${esc(f.getAll("map_rotation").join(", ")||"None selected")}</dd></dl>`;};
    $("#ngProfileBack").onclick=()=>{step=Math.max(0,step-1);show();};
    $("#ngProfileNext").onclick=()=>{const current=steps[step];for(const field of current.querySelectorAll("input[required],select[required],textarea[required]"))if(!field.reportValidity())return;if(step===3&&!form.querySelectorAll('input[name="map_rotation"]:checked').length){msg($("#ngProfileMsg"),"Select at least one map.",true);return;}step=Math.min(4,step+1);show();};
    form.onsubmit=async e=>{e.preventDefault();if(!ready())return;const button=$("#ngProfileSave");button.disabled=true;msg($("#ngProfileMsg"),"Saving organizer profile…");try{
      const f=new FormData(form);let logo=p.logo_url;const file=f.get("logo");const {data:{user}}=await db.auth.getUser();
      if(file&&file.size)logo=await uploadImage(file,"organizer/"+user.id);
      const points=String(f.get("placement_points")).split(",").map(x=>Number(x.trim()));if(points.length!==8||points.some(x=>!Number.isFinite(x)||x<0))throw new Error("Enter exactly 8 valid non-negative placement point values.");
      const profile={organization_name:String(f.get("organization_name")).trim(),organizer_name:String(f.get("organizer_name")).trim(),country:String(f.get("country")).trim(),city:String(f.get("city")).trim(),bio:String(f.get("bio")).trim(),logo_url:logo,league_format:f.get("league_format"),game_mode:f.get("game_mode"),team_slots:Number(f.get("team_slots")),booyah_points:Number(f.get("booyah_points")),kill_points:Number(f.get("kill_points")),placement_points:points,map_rotation:f.getAll("map_rotation")};
      const {error}=await db.auth.updateUser({data:{ng_organizer_profile:profile}});if(error)throw error;
      const label=$("#organizerAccountLabel");if(label)label.textContent=(user.email||"Organizer")+" · "+profile.organization_name;
      msg($("#ngProfileMsg"),"Organizer profile saved successfully.");showAdminToast("Organizer profile saved","success");
    }catch(error){msg($("#ngProfileMsg"),"Save failed: "+(error.message||String(error)),true);}finally{button.disabled=false;}};
    show();
  }).catch(error=>{host.innerHTML='<p class="form-msg">Could not load organizer profile: '+esc(error.message||String(error))+'</p>';});
}

/* TOURNAMENT CREATE / EDIT — SINGLE FORM */
function openTournamentEditor(tournament = null) {
  const editing = Boolean(tournament);
  const profileDefaults = editing ? null : (window.ngOrganizerProfile || NG_PROFILE_DEFAULTS);
  document.querySelector("#tournamentEditorOverlay")?.remove();
  const value = (key, fallback = "") => esc(tournament?.[key] ?? fallback);
  const overlay = document.createElement("div");
  overlay.id = "tournamentEditorOverlay";
  overlay.className = "tournament-editor-overlay";
  overlay.innerHTML = `
    <section class="tournament-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="tournamentEditorTitle">
      <button class="tournament-editor-close" type="button" aria-label="Close">×</button>
      <p class="eyebrow">EVENT SETUP</p>
      <h2 id="tournamentEditorTitle">${editing ? "Edit Tournament" : "Create Tournament"}</h2>
      <p class="muted small">Tournament type can be changed later from Edit Tournament. Existing registrations and results stay attached.</p>
      <form id="tournamentEditorForm" class="form-grid compact">
        <label class="full">Tournament Name<input name="name" required maxlength="100" value="${value("tournament_name")}" placeholder="e.g. 9PM CHAMPION RUSH"></label>
        <label>Entry Fee (BDT)<input name="fee" type="number" min="0" step="0.01" required value="${value("entry_fee",0)}"></label>
        <label>Prize Pool<input name="prize" value="${value("prize_pool")}" placeholder="e.g. ৳5,000"></label>
        <label>Game Mode<select name="mode"><option value="Solo" ${(tournament?.game_mode||profileDefaults?.game_mode)==="Solo"?"selected":""}>Solo</option><option value="Duo" ${(tournament?.game_mode||profileDefaults?.game_mode)==="Duo"?"selected":""}>Duo</option><option value="Squad" ${(tournament?.game_mode||profileDefaults?.game_mode)==="Squad"?"selected":""}>Squad</option></select></label>
        <div class="full map-picker">
          <p class="map-picker-title">Choose Tournament Maps <span class="muted">(select one or multiple)</span></p>
          <div class="map-checkbox-grid">
            ${["Bermuda","Purgatory","Kalahari","Alpine","NexTerra","Solara"].map(mapName => `<label class="check map-choice"><input type="checkbox" name="tournamentMaps" value="${mapName}" ${(tournament ? String(tournament.map_name || "").split(",").map(x=>x.trim()).includes(mapName) : (profileDefaults?.map_rotation || ["Bermuda"]).includes(mapName)) ? "checked" : ""}> ${mapName}</label>`).join("")}
            ${tournament?.map_name && String(tournament.map_name).split(",").map(x=>x.trim()).filter(x=>x && !["Bermuda","Purgatory","Kalahari","Alpine","NexTerra","Solara"].includes(x)).map(mapName=>`<label class="check map-choice"><input type="checkbox" name="tournamentMaps" value="${esc(mapName)}" checked> ${esc(mapName)}</label>`).join("")}
          </div>
          <div class="map-schedule-inline">
            <p class="map-picker-title">Map-wise Match Time & Notes <span class="muted">(Optional)</span></p>
            <p class="muted small">Map select করলে তার পাশেই Match Number, Date/Time ও Notes দিতে পারবে।</p>
            <div id="mapScheduleFields"></div>
          </div>
        </div>
        <div class="full tournament-optional-schedule">
          <label class="full">YouTube Live URL (optional)<input name="liveStreamUrl" type="url" value="${value("live_stream_url")}" placeholder="Paste YouTube Live URL here"><small class="muted">URL দিলে Public page-এ LIVE banner ও video দেখাবে। URL খালি করলে LIVE বন্ধ হবে।</small></label>
        </div>
        <label>Total Slots<input name="slots" type="number" min="1" step="1" required value="${value("total_slots",profileDefaults?.team_slots||48)}"></label>
        <label>bKash Number<input name="bkash" value="${value("bkash_number")}" placeholder="01XXXXXXXXX"></label>
        <label class="full">Tournament Type
          <select name="eventType" required>
            <option value="regular" ${(tournament?.event_type || "regular")==="regular"?"selected":""}>Regular Match</option>
            <option value="live" ${tournament?.event_type==="live"?"selected":""}>Live Match</option>
          </select>
          <small class="muted">This identifies the tournament category. It does not start/stop the actual broadcast.</small>
        </label>
        <label class="full">Competition Format
          <select name="formatType" required>
            <option value="daily_scrims" ${(tournament?.format_type||"daily_scrims")==="daily_scrims"?"selected":""}>Daily Scrims</option>
            <option value="champion_rush" ${tournament?.format_type==="champion_rush"?"selected":""}>Champion Rush · Target Points</option>
            <option value="qualifiers" ${tournament?.format_type==="qualifiers"?"selected":""}>Qualifiers</option>
            <option value="multi_stage" ${tournament?.format_type==="multi_stage"?"selected":""}>Multi-Stage League</option>
          </select>
        </label>
        <label class="format-target-field" ${tournament?.format_type==="champion_rush"?"":"hidden"}>Target Points
          <input name="targetPoints" type="number" min="1" step="1" value="${value("target_points",0)}" placeholder="e.g. 80">
          <small class="muted">Champion Rush ends when a team reaches the target and then wins a Booyah.</small>
        </label>
        <label class="format-stages-field" ${["qualifiers","multi_stage"].includes(tournament?.format_type)?"":"hidden"}>Stage Names
          <textarea name="stageNames" rows="3" placeholder="Qualifier 1&#10;Qualifier 2&#10;Grand Final">${esc((Array.isArray(tournament?.stage_config)?tournament.stage_config:[]).map(x=>typeof x==="string"?x:x.name||"").join("\n"))}</textarea>
          <small class="muted">One stage per line. The final line is treated as the final stage; earlier stages use the advancement cut line below.</small>
          <span class="small">Teams advancing from each qualifying stage
            <input name="advanceCount" type="number" min="1" max="48" step="1" value="${Number(tournament?.stage_config?.[0]?.advance_count ?? 6)}">
          </span>
          <small class="muted">Default is 6. Change this to match your tournament rules.</small>
        </label>
        <label>Kill Points per Elimination
          <input name="killPointValue" type="number" min="0" step="1" value="${value("kill_point_value",1)}">
        </label>
        <label class="full">Placement Points · 1st to 10th
          <input name="placementPoints" value="${esc(Array.from({length:10},(_,i)=>(tournament?.placement_points_config||{})[String(i+1)] ?? [12,9,8,7,6,5,4,3,2,1][i]).join(", "))}" placeholder="12, 9, 8, 7, 6, 5, 4, 3, 2, 1">
          <small class="muted">Comma-separated scoring values. These values will be used for automatic placement scoring.</small>
        </label>
        <label class="full">Payment Instructions<textarea name="instructions" rows="2" placeholder="Send Money and submit TrxID.">${value("payment_instructions", "Send Money and submit TrxID.")}</textarea></label>
        <div class="full tournament-editor-actions">
          <button class="btn" type="submit">${editing ? "Save Changes" : "Create Tournament"}</button>
          <button class="btn btn-outline tournament-editor-cancel" type="button">Cancel</button>
        </div>
        <p class="form-msg full" id="tournamentEditorMsg"></p>
      </form>
    </section>`;
  document.body.appendChild(overlay);

  // Guided four-step tournament setup. Existing Supabase fields and save logic remain unchanged.
  const editorForm = overlay.querySelector("#tournamentEditorForm");
  editorForm.noValidate = true;
  const wizardSteps = [
    { title: "Identity", hint: "Name your event and set its entry fee." },
    { title: "Game setup", hint: "Choose the game mode and event category." },
    { title: "Maps & schedule", hint: "Select maps and optionally add match times." },
    { title: "Registration", hint: "Set team slots and payment instructions." }
  ];
  const wizardHeader = document.createElement("div");
  wizardHeader.className = "ng-wizard-head";
  wizardHeader.innerHTML = '<div class="ng-wizard-progress"></div><div class="ng-wizard-caption" aria-live="polite"></div>';
  editorForm.before(wizardHeader);
  const stepContainers = wizardSteps.map((step, index) => {
    const section = document.createElement("section");
    section.className = "ng-wizard-step";
    section.dataset.step = String(index);
    section.setAttribute("aria-label", step.title);
    editorForm.append(section);
    return section;
  });
  const originalFields = [...editorForm.children].filter(el => el !== stepContainers[0] && !el.classList.contains("ng-wizard-step"));
  const fieldFor = name => originalFields.find(el => el.matches("label") && el.querySelector('[name="' + name + '"]'));
  ["name","fee","prize"].forEach(name => { const el=fieldFor(name); if(el) stepContainers[0].append(el); });
  ["mode","eventType","formatType","targetPoints","stageNames","killPointValue","placementPoints"].forEach(name => { const el=fieldFor(name); if(el) stepContainers[1].append(el); });
  [".map-picker",".tournament-optional-schedule"].forEach(selector => { const el=originalFields.find(x=>x.matches(selector)); if(el) stepContainers[2].append(el); });
  ["slots","bkash"].forEach(name => { const el=fieldFor(name); if(el) stepContainers[3].append(el); });
  const instructionsField = originalFields.find(el => el.matches("label") && el.querySelector('[name="instructions"]'));
  if(instructionsField) stepContainers[3].append(instructionsField);
  originalFields.filter(el => !el.parentElement || el.parentElement === editorForm).forEach(el => stepContainers[3].append(el));

  const wizardNav = document.createElement("div");
  wizardNav.className = "ng-wizard-nav";
  wizardNav.innerHTML = '<button class="btn btn-outline ng-wizard-back" type="button">Back</button><span class="ng-wizard-count">STEP 1 OF 4</span><button class="btn ng-wizard-next" type="button">Continue</button>';
  editorForm.append(wizardNav);
  let currentWizardStep = 0;
  const renderWizardStep = () => {
    stepContainers.forEach((section, index) => { section.hidden = index !== currentWizardStep; });
    const progress = wizardHeader.querySelector(".ng-wizard-progress");
    progress.innerHTML = wizardSteps.map((step,index) => '<span class="' + (index===currentWizardStep?'current':index<currentWizardStep?'complete':'') + '"><i>'+(index+1)+'</i><b>'+step.title+'</b></span>').join("");
    wizardHeader.querySelector(".ng-wizard-caption").textContent = wizardSteps[currentWizardStep].hint;
    wizardNav.querySelector(".ng-wizard-back").disabled = currentWizardStep === 0;
    wizardNav.querySelector(".ng-wizard-count").textContent = "STEP " + (currentWizardStep+1) + " OF 4";
    wizardNav.querySelector(".ng-wizard-next").hidden = currentWizardStep === 3;
    editorForm.querySelector('button[type="submit"]').closest(".full").hidden = currentWizardStep !== 3;
  };
  const validateWizardStep = () => {
    const requiredNames = [["name","fee"],["mode","eventType"],[],["slots"]];
    for (const name of requiredNames[currentWizardStep]) {
      const input = editorForm.querySelector('[name="' + name + '"]');
      if (!input || !String(input.value).trim() || (input.type === "number" && (!Number.isFinite(Number(input.value)) || Number(input.value) < Number(input.min || 0)))) {
        input?.focus();
        msg(editorForm.querySelector("#tournamentEditorMsg"), "Please complete the required fields on this step.", true);
        return false;
      }
    }
    if (currentWizardStep === 2 && !editorForm.querySelector('input[name="tournamentMaps"]:checked')) {
      msg(editorForm.querySelector("#tournamentEditorMsg"), "Select at least one tournament map to continue.", true);
      return false;
    }
    return true;
  };
  wizardNav.querySelector(".ng-wizard-back").addEventListener("click", () => { currentWizardStep=Math.max(0,currentWizardStep-1); renderWizardStep(); });
  wizardNav.querySelector(".ng-wizard-next").addEventListener("click", () => { if(!validateWizardStep()) return; currentWizardStep=Math.min(3,currentWizardStep+1); renderWizardStep(); });
  renderWizardStep();

  const formatSelect=editorForm.querySelector('[name="formatType"]');
  const syncFormatFields=()=>{const format=formatSelect?.value;const target=editorForm.querySelector(".format-target-field");const stages=editorForm.querySelector(".format-stages-field");if(target)target.hidden=format!=="champion_rush";if(stages)stages.hidden=!["qualifiers","multi_stage"].includes(format);};
  formatSelect?.addEventListener("change",syncFormatFields);syncFormatFields();
  const close = () => overlay.remove();
  const mapScheduleHost = overlay.querySelector("#mapScheduleFields");
  const createMapScheduleRow = (mapName) => {
    const row = document.createElement("div");
    row.className = "map-schedule-row";
    row.dataset.mapName = mapName;
    const title = document.createElement("strong");
    title.textContent = mapName;
    const inputs = document.createElement("div");
    inputs.className = "map-schedule-inputs";
    const makeField = (labelText, className, type, placeholder, maxLength) => {
      const label = document.createElement("label");
      label.append(document.createTextNode(labelText));
      const input = document.createElement("input");
      input.type = type;
      input.className = className;
      if (placeholder) input.placeholder = placeholder;
      if (type === "number") { input.min = "1"; input.step = "1"; }
      if (maxLength) input.maxLength = maxLength;
      label.append(input);
      return label;
    };
    const stageLabel=document.createElement("label");
    stageLabel.append(document.createTextNode("Stage"));
    const stageSelect=document.createElement("select");
    stageSelect.className="map-schedule-stage";
    const stageList=String(editorForm.querySelector('[name="stageNames"]')?.value||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    (stageList.length?stageList:["Main Stage"]).forEach(stage=>{const option=document.createElement("option");option.value=stage;option.textContent=stage;stageSelect.append(option);});
    stageLabel.append(stageSelect);
    inputs.append(stageLabel,
      makeField("Match Number", "map-schedule-match", "number", "e.g. 1"),
      makeField("Date & time", "map-schedule-time", "datetime-local", ""),
      makeField("Schedule Notes (optional)", "map-schedule-notes", "text", "এই Map-এর জন্য note", 250)
    );
    row.append(title, inputs);
    return row;
  };
  const renderMapScheduleFields = () => {
    const selectedMaps = [...overlay.querySelectorAll('input[name="tournamentMaps"]:checked')].map(input => input.value);
    const existingRows = new Map(
      [...mapScheduleHost.querySelectorAll(".map-schedule-row")].map(row => [row.dataset.mapName, row])
    );
    const selectedSet = new Set(selectedMaps);
    existingRows.forEach((row, mapName) => {
      if (!selectedSet.has(mapName)) row.remove();
    });
    selectedMaps.forEach(mapName => {
      const row = existingRows.get(mapName) || createMapScheduleRow(mapName);
      // Re-append moves an existing row without rebuilding its inputs or clearing values.
      mapScheduleHost.append(row);
    });
    if (!selectedMaps.length) {
      mapScheduleHost.innerHTML = '<p class="muted small">প্রথমে অন্তত একটি Map select করো।</p>';
    } else {
      mapScheduleHost.querySelector(".muted.small")?.remove();
    }
  };
  overlay.querySelectorAll('input[name="tournamentMaps"]').forEach(input => input.addEventListener("change", renderMapScheduleFields));
  editorForm.querySelector('[name="stageNames"]')?.addEventListener("input",()=>{
    const names=String(editorForm.querySelector('[name="stageNames"]').value||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    mapScheduleHost.querySelectorAll(".map-schedule-stage").forEach(select=>{
      const current=select.value;select.innerHTML="";
      (names.length?names:["Main Stage"]).forEach(stage=>{const option=document.createElement("option");option.value=stage;option.textContent=stage;select.append(option);});
      if(names.includes(current))select.value=current;
    });
  });
  renderMapScheduleFields();
  overlay.querySelector(".tournament-editor-close").addEventListener("click", close);
  overlay.querySelector(".tournament-editor-cancel").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  overlay.querySelector("#tournamentEditorForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (!ready()) return;
    const form = e.currentTarget, fd = new FormData(form);
    const fee = Number(fd.get("fee")), slots = Number(fd.get("slots"));
    const name = String(fd.get("name") || "").trim();
    const selectedMaps = [...form.querySelectorAll('input[name="tournamentMaps"]:checked')].map(x => x.value);
    const mapScheduleRows = [...form.querySelectorAll(".map-schedule-row")].map(row => ({
      map_name: row.dataset.mapName,
      match_no: Number(row.querySelector(".map-schedule-match").value),
      date_time: String(row.querySelector(".map-schedule-time").value || ""),
      notes: String(row.querySelector(".map-schedule-notes").value || "").trim() || null, stage_name: String(row.querySelector(".map-schedule-stage")?.value||"Main Stage")
    }));
    const schedulesToAdd = mapScheduleRows.filter(row => row.date_time || row.match_no);
    const addSchedule = schedulesToAdd.length > 0;
    const msgBox = form.querySelector("#tournamentEditorMsg");
    if (!name || !Number.isFinite(fee) || fee < 0 || !Number.isInteger(slots) || slots < 1 || !selectedMaps.length) {
      msg(msgBox, "Check the tournament name, entry fee, slots and select at least one map.", true);
      return;
    }
    const scheduleRows = [];
    for (const row of schedulesToAdd) {
      if (!Number.isInteger(row.match_no) || row.match_no < 1 || !row.date_time) {
        msg(msgBox, row.map_name + ": Match Number এবং Date/Time দুটোই পূরণ করো, অথবা দুটোই খালি রাখো।", true);
        return;
      }
      const parts = row.date_time.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
      if (!parts) { msg(msgBox, row.map_name + ": valid Date & Time দাও।", true); return; }
      const stamp = new Date(row.date_time).toISOString();
      if (!Number.isFinite(Date.parse(stamp))) { msg(msgBox, row.map_name + ": valid Date & Time দাও।", true); return; }
      scheduleRows.push({ map_name: row.map_name, match_no: row.match_no, scheduled_at: stamp, notes: row.notes, stage_name: row.stage_name, status: "published" });
    }
    const payload = {
      tournament_name: name,
      entry_fee: fee,
      prize_pool: String(fd.get("prize") || "").trim(),
      game_mode: String(fd.get("mode") || "Squad"),
      map_name: selectedMaps.join(", "),
      total_slots: slots,
      bkash_number: String(fd.get("bkash") || "").trim(),
      payment_instructions: String(fd.get("instructions") || "").trim(),
      event_type: fd.get("eventType") === "live" ? "live" : "regular",
      format_type: String(fd.get("formatType")||"daily_scrims"),
      target_points: Number(fd.get("targetPoints")||0),
      kill_point_value: Number(fd.get("killPointValue")||1),
      placement_points_config: Object.fromEntries(String(fd.get("placementPoints")||"12,9,8,7,6,5,4,3,2,1").split(",").map(x=>Number(x.trim())).map((points,index)=>[String(index+1),points])),
      stage_config: String(fd.get("stageNames")||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map((name,index)=>({stage_no:index+1,name,advance_count:Number(fd.get("advanceCount")||6)}))
    };
    const placementInput=String(fd.get("placementPoints")||"").split(",").map(x=>Number(x.trim()));
    if(!["daily_scrims","champion_rush","qualifiers","multi_stage"].includes(payload.format_type)){msg(msgBox,"Choose a valid competition format.",true);return;}
    if(!Number.isInteger(payload.kill_point_value)||payload.kill_point_value<0){msg(msgBox,"Kill points must be a non-negative whole number.",true);return;}
    if(placementInput.length!==10||placementInput.some(x=>!Number.isInteger(x)||x<0)){msg(msgBox,"Enter exactly 10 non-negative placement point values.",true);return;}
    if(payload.format_type==="champion_rush"&&(!Number.isInteger(payload.target_points)||payload.target_points<1)){msg(msgBox,"Enter a valid Champion Rush target point value.",true);return;}
    if(["qualifiers","multi_stage"].includes(payload.format_type)&&!payload.stage_config.length){msg(msgBox,"Add at least one stage name.",true);return;}
    if(["qualifiers","multi_stage"].includes(payload.format_type)&&(!Number.isInteger(Number(fd.get("advanceCount")||6))||Number(fd.get("advanceCount")||6)<1||Number(fd.get("advanceCount")||6)>=slots)){msg(msgBox,"Advancing team count must be at least 1 and lower than total slots.",true);return;}
    const rawLiveUrl = String(fd.get("liveStreamUrl") || "").trim();
    const liveStreamUrl = rawLiveUrl ? safeHttpUrl(rawLiveUrl) : null;
    if (rawLiveUrl && !liveStreamUrl) {
      msg(msgBox, "একটি valid http/https YouTube Live URL দাও।", true);
      return;
    }
    payload.live_stream_url = liveStreamUrl;
    payload.is_live = Boolean(liveStreamUrl);
    payload.live_started_at = liveStreamUrl
      ? (tournament?.is_live && tournament?.live_started_at ? tournament.live_started_at : new Date().toISOString())
      : null;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = editing ? "Saving…" : "Creating…";
    try {
      let result;
      if (editing) {
        result = await db.from("tournaments").update(payload).eq("id", tournament.id).select("id").maybeSingle();
        if (result.error) throw result.error;
        if (!result.data?.id) throw new Error("No tournament was updated. Refresh and try again.");
      } else {
        result = await db.from("tournaments").insert({...payload, is_active:false}).select("id").single();
        if (result.error) throw result.error;
        selectedTournamentId = result.data.id;
      }
      if (addSchedule) {
        const rowsToInsert = scheduleRows.map(row => ({ ...row, tournament_id: editing ? tournament.id : selectedTournamentId }));
        const scheduleResult = await db.from("tournament_match_schedule").upsert(rowsToInsert, { onConflict: "tournament_id,stage_name,match_no,map_name" });
        if (scheduleResult.error) {
          console.error("Tournament saved, optional schedule failed:", scheduleResult.error.message);
          close();
          await loadAdmin();
          await loadAdminSchedule();
          alert("Tournament saved successfully, but the optional schedule could not be saved: " + scheduleResult.error.message + ". You can add it later from Schedule.");
          return;
        }
      }
      close();
      alert(editing ? (addSchedule ? "Tournament updated and per-map schedules added!" : "Tournament updated successfully!") : (addSchedule ? "Tournament and per-map schedules created successfully!" : "Tournament created successfully!"));
      await loadAdmin();
      await loadAdminSchedule();
      if (activeTournament?.id === (editing ? tournament.id : selectedTournamentId)) {
        await loadActiveTournament();
        await loadSettings();
        await loadPublic();
      }
    } catch (error) {
      msg(msgBox, (editing ? "Update failed: " : "Creation failed: ") + (error?.message || String(error)), true);
      submit.disabled = false;
      submit.textContent = editing ? "Save Changes" : "Create Tournament";
    }
  });
}
window.createTournament = async () => {
  if (!ready()) return;
  openTournamentEditor(null);
};
window.editTournament = async id => {
  if (!ready()) return;
  const tournament = tournamentsCache.find(t => t.id === id);
  if (!tournament) {
    alert("Tournament not found. Refresh the tournament list and try again.");
    return;
  }
  openTournamentEditor(tournament);
};

/* ACTIVATE TOURNAMENT */

window.activateTournament = async id => {
  if (!ready()) return;

  const tournament = tournamentsCache.find(t => t.id === id);
  if (!tournament) return;

  if (!await askConfirmation(`Make "${tournament.tournament_name}" active?`)) return;

  // Activate only this tournament; other active tournaments stay active.
  const { data: activated, error: onError } = await db
    .from("tournaments")
    .update({ is_active: true })
    .eq("id", id)
    .select("id,is_active")
    .maybeSingle();

  if (onError || !activated?.is_active) {
    const reason = onError?.message || "No row was updated. Check the tournaments UPDATE policy in Supabase (RLS).";
    alert("Could not activate tournament.\\n" + reason);
    await loadAdmin();
    return;
  }

  selectedTournamentId = id;

  alert("Active tournament changed successfully!");

  await loadActiveTournament();
  await loadAdmin();
  await loadPublic();
};

window.deactivateTournament = async id => {
  if (!ready()) return;
  const tournament = tournamentsCache.find(t => t.id === id);
  if (!tournament) return;
  if (!await askConfirmation(`Make "${tournament.tournament_name}" inactive?`)) return;

  const { error } = await db.from("tournaments")
    .update({ is_active: false, is_live: false }).eq("id", id);

  if (error) {
    alert("Could not deactivate tournament: " + error.message);
    return;
  }

  if (selectedPublicTournamentId === id) selectedPublicTournamentId = null;
  await loadAdmin();
  await loadPublic();
};

/* TOURNAMENT ARCHIVE / RESTORE / SAFE DELETE */
window.archiveTournament = async id => {
  if (!ready()) return;
  const t = tournamentsCache.find(x => x.id === id);
  if (!t || t.is_archived) return;
  if (!await askConfirmation('Archive this tournament? It will be hidden publicly; registrations and results remain saved.')) return;
  const { data, error } = await db.from('tournaments').update({ is_archived: true, is_active: false, is_live: false }).eq('id', id).select('id').maybeSingle();
  if (error || !data) { alert('Archive failed: ' + (error?.message || 'No row updated.')); return; }
  if (selectedTournamentId === id) selectedTournamentId = null;
  if (selectedPublicTournamentId === id) selectedPublicTournamentId = null;
  await loadActiveTournament(); await loadAdmin(); await loadPublic();
};
window.restoreTournament = async id => {
  if (!ready()) return;
  const t = tournamentsCache.find(x => x.id === id); if (!t || !t.is_archived) return;
  if (!await askConfirmation('Restore this tournament? It will remain inactive until activated.')) return;
  const { data, error } = await db.from('tournaments').update({ is_archived: false, is_active: false, is_live: false }).eq('id', id).select('id').maybeSingle();
  if (error || !data) { alert('Restore failed: ' + (error?.message || 'No row updated.')); return; }
  selectedTournamentId = id; await loadAdmin(); await loadActiveTournament(); await loadPublic();
};
window.permanentlyDeleteArchivedTournament = async id => {
  if (!ready()) return;
  const t = tournamentsCache.find(x => x.id === id);
  if (!t || !t.is_archived) { alert("Only archived tournaments can be permanently deleted."); return; }
  const [teamCheck, resultCheck, liveCheck] = await Promise.all([
    db.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    db.from("match_results").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    db.from("match_live_sessions").select("id", { count: "exact", head: true }).eq("tournament_id", id)
  ]);
  if (teamCheck.error || resultCheck.error || liveCheck.error) { alert("Could not check archived tournament data. Nothing was deleted."); return; }
  const teamCount = teamCheck.count || 0, resultCount = resultCheck.count || 0, liveCount = liveCheck.count || 0;
  const warning = "Permanently delete \"" + (t.tournament_name || "this tournament") + "\"?\n\n" + teamCount + " team registrations, " + resultCount + " match results and " + liveCount + " live session records will also be deleted. Its schedule will be removed too.\n\nThis cannot be undone. Other tournaments will not be affected.";
  if (!await askConfirmation(warning, { confirmText: "Delete permanently", danger: true })) return;
  const liveDelete = await db.from("match_live_sessions").delete().eq("tournament_id", id);
  if (liveDelete.error) { alert("Could not delete live session records: " + liveDelete.error.message + ". Tournament data was kept."); return; }
  const resultDelete = await db.from("match_results").delete().eq("tournament_id", id);
  if (resultDelete.error) { alert("Could not delete match results: " + resultDelete.error.message + ". Remaining tournament data was kept."); return; }
  const teamDelete = await db.from("teams").delete().eq("tournament_id", id);
  if (teamDelete.error) { alert("Could not delete team registrations: " + teamDelete.error.message + ". Remaining tournament data was kept."); return; }
  const tournamentDelete = await db.from("tournaments").delete().eq("id", id).eq("is_archived", true).select("id").maybeSingle();
  if (tournamentDelete.error || !tournamentDelete.data) { alert("Could not delete the archived tournament: " + (tournamentDelete.error?.message || "No row deleted.")); return; }
  if (selectedTournamentId === id) selectedTournamentId = null;
  if (selectedPublicTournamentId === id) selectedPublicTournamentId = null;
  alert("Archived tournament and its related registrations, results and live records were deleted.");
  await loadActiveTournament(); await loadAdmin(); await loadPublic();
};
window.deleteTournament = async id => {
  if (!ready()) return;
  const t = tournamentsCache.find(x => x.id === id); if (!t) return;
  const [teamCheck, resultCheck] = await Promise.all([db.from('teams').select('id').eq('tournament_id', id).limit(1), db.from('match_results').select('id').eq('tournament_id', id).limit(1)]);
  if (teamCheck.error || resultCheck.error) { alert('Could not check tournament history. Nothing was deleted.'); return; }
  if ((teamCheck.data || []).length || (resultCheck.data || []).length) { alert('This tournament has registrations or match results. Archive it instead to preserve its history.'); return; }
  if (!await askConfirmation('Permanently delete this empty tournament? This cannot be undone.')) return;
  const { data, error } = await db.from('tournaments').delete().eq('id', id).select('id').maybeSingle();
  if (error || !data) { alert('Delete failed: ' + (error?.message || 'No row deleted.')); return; }
  if (selectedTournamentId === id) selectedTournamentId = null; await loadAdmin(); await loadActiveTournament(); await loadPublic();
};

window.startTournamentLive = async id => {
  if (!ready()) return;
  const t = tournamentsCache.find(x => x.id === id);
  if (!t) return;
  const rawUrl = String($("#tournamentLiveUrl")?.value || $("#liveTournamentBroadcastUrl")?.value || "").trim();
  const stream = rawUrl ? safeHttpUrl(rawUrl) : null;
  if (rawUrl && !stream) { alert("Enter a valid http/https live URL."); return; }
  if (!await askConfirmation('Start the public LIVE banner for "' + t.tournament_name + '"?')) return;
  const { error } = await db.from("tournaments").update({is_live:true,live_stream_url:stream,live_started_at:new Date().toISOString()}).eq("id",id);
  if (error) { alert("Could not start tournament live: " + error.message); return; }
  await loadActiveTournament(); await loadAdmin(); await loadPublic();
};
window.endTournamentLive = async id => {
  if (!ready()) return;
  const t = tournamentsCache.find(x => x.id === id);
  if (!t || !await askConfirmation('End the public LIVE status for "' + t.tournament_name + '"?')) return;
  const { error } = await db.from("tournaments").update({is_live:false}).eq("id",id);
  if (error) { alert("Could not end tournament live: " + error.message); return; }
  await loadActiveTournament(); await loadAdmin(); await loadPublic();
};

/* SELECT TOURNAMENT */

window.viewTournament = async id => {
  selectedTournamentId = id;
  await loadAdmin();
  await loadAdminSchedule();
};

/* ADMIN DASHBOARD */


async function loadAdmin() {
  const tournaments = await loadTournaments();

  const visibleTournaments = tournaments.filter(t => !t.is_archived);
  const archivedTournaments = tournaments.filter(t => t.is_archived);
  const active = visibleTournaments.find(t => t.is_active);

  if (
    !selectedTournamentId ||
    !visibleTournaments.some(t => t.id === selectedTournamentId)
  ) {
    selectedTournamentId = active?.id || null;
  }

  const currentTournament = visibleTournaments.find(
    t => t.id === selectedTournamentId
  );

  // Show settings for selected tournament
  const settingsForm = $("#settingsForm");

  if (settingsForm && currentTournament) {
    settingsForm.elements.entryFee.value =
      currentTournament.entry_fee ?? 0;

    settingsForm.elements.bkashNumber.value =
      currentTournament.bkash_number || "";

    settingsForm.elements.instructions.value =
      currentTournament.payment_instructions || "";
  }


  const tournamentBox = `
    <div class="card" style="padding:15px;margin-bottom:15px">
      <h3>Tournament Management</h3>

      <button class="btn" onclick="createTournament()">
        + Create New Tournament
      </button>

      <p style="margin-top:15px">
        <b>Active Tournament:</b>
        ${esc(active?.tournament_name || "None")}
      </p>

      <label>
        Select Tournament

        <select
          onchange="viewTournament(this.value)"
          style="width:100%;padding:10px;margin-top:5px"
        >
          ${visibleTournaments.map(t => `
            <option
              value="${t.id}"
              ${t.id === selectedTournamentId ? "selected" : ""}
            >
              ${esc(t.tournament_name)}
              · ${t.is_live === true ? "LIVE MATCH" : "REGULAR"}${t.is_active ? " · ACTIVE" : " · INACTIVE"} · ${new Date(t.created_at).toLocaleDateString("en-GB")} · ${t.id.slice(0,6).toUpperCase()}
            </option>
          `).join("")}
        </select>
      </label>

      ${currentTournament ? `
        <div style="margin-top:12px">
          <button
            class="btn btn-outline mini"
            onclick="editTournament('${currentTournament.id}')"
          >
            Edit Tournament
          </button>

          ${!currentTournament.is_active ? `
            <button class="btn mini"
              onclick="activateTournament('${currentTournament.id}')">Make Active</button>
          ` : `
            <button class="btn btn-outline mini danger"
              onclick="deactivateTournament('${currentTournament.id}')">Make Inactive</button>
          `}
          <button class="btn btn-outline mini" onclick="archiveTournament('${currentTournament.id}')">Archive</button>
        </div>

      <p style="margin-top:10px">
          Type: ${currentTournament.is_live === true ? "Live Match" : "Regular Match"}
          • Entry Fee: ৳${Number(currentTournament.entry_fee || 0)}
          • Mode: ${esc(currentTournament.game_mode || "Squad")}
          • Slots: ${esc(currentTournament.total_slots || "Not set")}
        </p>
      ` : ""}
      ${archivedTournaments.length ? `
        <div class="card" style="padding:12px;margin-top:15px">
          <h3>Archived Tournaments (${archivedTournaments.length})</h3>
          ${archivedTournaments.map(t => `
            <div class="admin-row">
              <div><b>${esc(t.tournament_name)}</b><small>Archived</small></div>
              <div class="admin-actions">
                <button class="btn mini" onclick="restoreTournament(this.dataset.id)" data-id="${t.id}">Restore</button>
                <button class="btn btn-outline mini danger" onclick="permanentlyDeleteArchivedTournament(this.dataset.id)" data-id="${t.id}">Delete</button>
              </div>
            </div>
          `).join("")}
        </div>
      ` : ""}
    </div>
  `;

  const managerHost = $("#tournamentManagement");
  if (managerHost) managerHost.innerHTML = tournamentBox;

  if (!selectedTournamentId) {
    $("#adminTeams").innerHTML = "<p>Select or create a tournament to manage registrations.</p>";
    $("#rejectedTeams").innerHTML = '<div class="card">No rejected teams for this tournament.</div>';
    $("#adminResults").innerHTML = "No tournament selected.";
    adminTeamsCache = [];
    return;
  }

  const { data, error } = await db
    .from("teams")
    .select("*")
    .eq("tournament_id", selectedTournamentId)
    .order("created_at", { ascending: false });

  if (error) {
    $("#adminTeams").innerHTML = `<p>${esc(error.message)}</p>`;
    $("#rejectedTeams").innerHTML = `<p>${esc(error.message)}</p>`;
    return;
  }

  adminTeamsCache = data || [];
  const overview = document.querySelector("#ngAdminOverview");
  if (overview) {
    const put = (id, value) => { const node=document.getElementById(id); if(node) node.textContent=String(value); };
    put("ngAdminTournamentCount", visibleTournaments.length);
    put("ngAdminTeamCount", adminTeamsCache.length);
    put("ngAdminApprovedCount", adminTeamsCache.filter(team=>team.status==="approved").length);
    put("ngAdminPendingCount", adminTeamsCache.filter(team=>team.status==="pending").length);
  }

  $("#adminTeams").innerHTML = `
    <div style="margin-bottom:15px">
      <button class="btn" onclick="addTeam()">+ Add New Team</button>
    </div>
    ${adminTeamsCache.some(t => t.status !== "rejected") ? adminTeamsCache.filter(t => t.status !== "rejected").map(t => `
      <div class="admin-row">
        <div>
          <b>${esc(t.team_name)}</b>
          <small>
            WhatsApp: ${esc(t.whatsapp)}
            • Payment: ${esc(t.payment_status || "pending")}
            • TrxID: ${esc(t.payment_trxid || "not provided")}
            • Registration: ${esc(t.status)}
          </small>
        </div>
        <div class="admin-actions">
          <button class="btn mini" onclick="verifyPayment('${t.id}', 'approved')">Verify Payment</button>
          <button class="btn btn-outline mini danger" onclick="verifyPayment('${t.id}', 'rejected')">Reject Payment</button>
          <button class="btn btn-outline mini" onclick="approveTeam('${t.id}')">Approve Team</button>
          <button class="btn btn-outline mini danger" onclick="rejectTeam('${t.id}')">Reject Team</button>
          <button class="btn btn-outline mini" onclick="editTeam('${t.id}')">Edit</button>
        </div>
      </div>
    `).join("") : "<p>No pending/approved registrations.</p>"}
  `;

  const rejected = adminTeamsCache.filter(t => t.status === "rejected");
  $("#rejectedTeams").innerHTML = `
    <div class="card" style="padding:12px">
      <h3>Rejected Teams (${rejected.length})</h3>
      ${rejected.length ? rejected.map(t => `
        <div class="admin-row">
          <div>
            <b>${esc(t.team_name)}</b>
            <small>WhatsApp: ${esc(t.whatsapp)} • Payment: ${esc(t.payment_status || "pending")} • Registration: rejected</small>
          </div>
          <div class="admin-actions">
            <button class="btn mini" onclick="approveTeam('${t.id}')">Approve Team</button>
            <button class="btn btn-outline mini" onclick="showTeam('${t.id}')">Details</button>
          </div>
        </div>
      `).join("") : "<p>No rejected teams for this tournament.</p>"}
    </div>
  `;

  const teamOpts = adminTeamsCache
    .filter(t => t.status === "approved")
    .map(t => `
      <option value="${t.id}">${esc(t.team_name)}</option>
    `)
    .join("");

  $("#resultTeamSelect").innerHTML =
    teamOpts || '<option value="">No approved teams</option>';

  const { data: rs, error: resultError } = await db
    .from("match_results")
    .select("*,teams(team_name)")
    .eq("tournament_id", selectedTournamentId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (resultError) {
    $("#adminResults").textContent = resultError.message;
    $("#resultPublishControls").textContent = "";
  } else {
    const grouped = new Map();
    (rs || []).forEach(r => {
      const key = String(r.match_no) + "::" + String(r.map_name);
      if (!grouped.has(key)) grouped.set(key, { matchNo: Number(r.match_no), mapName: r.map_name, rows: [] });
      grouped.get(key).rows.push(r);
    });
    const groups = [...grouped.values()].sort((a, b) => a.matchNo - b.matchNo || a.mapName.localeCompare(b.mapName));
    const controls = $("#resultPublishControls");
    if (controls) {
      controls.innerHTML = groups.map((group, index) => {
        const draftCount = group.rows.filter(r => !r.is_published).length;
        const publishedCount = group.rows.length - draftCount;
        const lockedCount = group.rows.filter(r => r.is_locked).length;
        const publish = draftCount > 0;
        const lock = lockedCount === 0;
        return `<div class="admin-row">
          <div><b>Match ${group.matchNo} • ${esc(group.mapName)}</b>
            <small>${publishedCount} Published • ${draftCount} Draft • ${lockedCount}/${group.rows.length} Locked</small>
          </div>
          <div class="admin-actions">
            <button class="btn btn-outline mini result-publish-toggle" type="button"
              data-group-index="${index}" data-publish="${publish ? "true" : "false"}"
              ${group.rows.length ? "" : "disabled"}>${publish ? "Publish match" : "Unpublish match"}</button>
            <button class="btn btn-outline mini result-lock-toggle" type="button"
              data-group-index="${index}" data-lock="${lock ? "true" : "false"}">${lock ? "Lock match" : "Unlock match"}</button>
            <button class="btn btn-outline mini result-card-open" type="button" data-group-index="${index}">Result card</button>
            <button class="btn btn-outline mini result-lock-history" type="button"
              data-group-index="${index}">Lock history</button>
          </div>
        </div>`;
      }).join("") || '<p class="empty">No match results to publish yet.</p>';
      controls.querySelectorAll(".result-publish-toggle").forEach(button => {
        button.addEventListener("click", () => {
          const group = groups[Number(button.dataset.groupIndex)];
          if (group) window.setMatchResultsPublished(group.matchNo, group.mapName, button.dataset.publish === "true");
        });
      });
      controls.querySelectorAll(".result-lock-toggle").forEach(button => {
        button.addEventListener("click", () => {
          const group = groups[Number(button.dataset.groupIndex)];
          if (group) window.setMatchResultsLocked(group.matchNo, group.mapName, button.dataset.lock === "true");
        });
      });
      controls.querySelectorAll(".result-card-open").forEach(button => {
        button.addEventListener("click", () => {
          const group = groups[Number(button.dataset.groupIndex)];
          if (group) window.openMatchResultCard(group.matchNo, group.mapName);
        });
      });
      controls.querySelectorAll(".result-lock-history").forEach(button => {
        button.addEventListener("click", () => {
          const group = groups[Number(button.dataset.groupIndex)];
          if (group) window.viewMatchLockHistory(group.matchNo, group.mapName);
        });
      });
    }
    $("#adminResults").innerHTML = (rs || []).map(r => `
      <div class="admin-row">
        <div>
          <b>
            Match ${r.match_no}
            • ${esc(r.map_name)}
            • ${esc(r.teams?.team_name || "")}
          </b>
          <small>
            ${r.is_published ? "Published" : "Draft"} • ${r.is_locked ? "Locked" : "Unlocked"}
            • Placement ${r.placement}
            • ${r.team_kills} kills
            • ${Number(r.placement_points) + Number(r.team_kills)} points
          </small>
        </div>
        <div class="admin-actions">
          <button class="btn btn-outline mini" onclick="viewResultHistory('${r.id}')">History</button>
          <button class="btn btn-outline mini" onclick="editResult('${r.id}')">Edit</button>
          <button class="btn btn-outline mini danger" onclick="deleteResult('${r.id}')">Delete</button>
        </div>
      </div>
    `).join("") || "No results yet.";
  }
}




/* MATCH RESULT CARD STUDIO — print-ready share graphic using saved match results */
window.openMatchResultCard = async (matchNo, mapName) => {
  if (!ready() || !selectedTournamentId) return;
  const [resultRes, teamRes] = await Promise.all([
    db.from("match_results").select("*").eq("tournament_id",selectedTournamentId).eq("match_no",Number(matchNo)).eq("map_name",mapName).eq("is_published",true).order("placement"),
    db.from("teams").select("id,team_name,logo_url").eq("tournament_id",selectedTournamentId)
  ]);
  if (resultRes.error || teamRes.error) { alert("Could not prepare result card: "+(resultRes.error?.message||teamRes.error?.message)); return; }
  const teamMap = new Map((teamRes.data||[]).map(t=>[t.id,t]));
  const rows = resultRes.data||[];
  if (!rows.length) { alert("Publish this match's results before creating a public result card."); return; }
  const ordered = [...rows].sort((x,y)=>Number(x.placement)-Number(y.placement)||Number(y.team_kills)-Number(x.team_kills));
  const htmlRows = ordered.map((r,i)=>{
    const t=teamMap.get(r.team_id)||{};
    const points=Number(r.placement_points||0)+Number(r.team_kills||0);
    return '<tr><td class="ng-card-rank">'+(i+1).toString().padStart(2,"0")+'</td><td><div class="ng-card-team">'+(t.logo_url?'<img src="'+esc(t.logo_url)+'" alt="">':'<span class="ng-card-team-mark">NG</span>')+'<b>'+esc(t.team_name||"Team")+'</b></div></td><td>'+Number(r.placement)+'</td><td>'+Number(r.team_kills)+'</td><td class="ng-card-points">'+points+'</td></tr>';
  }).join("");
  document.querySelector("#ngMatchResultCardModal")?.remove();
  const modal=document.createElement("div");
  modal.id="ngMatchResultCardModal";
  modal.className="ng-result-card-modal";
  modal.innerHTML='<div class="ng-result-card-toolbar"><span>RESULT CARD STUDIO · NEXT GEN</span><button type="button" class="btn btn-outline mini" data-close>Close</button><button type="button" class="btn mini" data-print>Print / Save PDF</button></div><article class="ng-result-card"><header><div class="ng-result-brand"><img src="ng-logo.webp" alt="NEXT GEN"><span><b>NEXT GEN</b><small>ESPORTS ORGANIZATION</small></span></div><span class="ng-result-label">OFFICIAL MATCH RESULTS</span></header><div class="ng-result-card-title"><p>FREE FIRE · TOURNAMENT RESULTS</p><h2>MATCH '+Number(matchNo)+'</h2><b>'+esc(mapName)+'</b></div><table><thead><tr><th>RANK</th><th>TEAM</th><th>PLACE</th><th>KILLS</th><th>POINTS</th></tr></thead><tbody>'+htmlRows+'</tbody></table><footer><span>YOUR BATTLE. YOUR LEGACY.</span><span>NEXT GEN · OFFICIAL</span></footer></article></div>';
  document.body.appendChild(modal);
  modal.querySelector("[data-close]").onclick=()=>modal.remove();
  modal.querySelector("[data-print]").onclick=()=>{document.body.classList.add("ng-print-result-card");window.print();setTimeout(()=>document.body.classList.remove("ng-print-result-card"),500);};
};

/* ROOMS & ROSTERS DIRECTOR — powered by existing tournament/team/schedule/result tables */
window.loadTournamentRoomDirector = async () => {
  const host = $("#roomDirectorContent");
  if (!host) return;
  if (!selectedTournamentId) {
    host.innerHTML = '<div class="card"><h3>No tournament selected</h3><p class="muted">Create or select a tournament in Event Manager first.</p></div>';
    return;
  }
  host.innerHTML = '<div class="ng-room-loading"><span class="ng-room-spinner"></span><b>Opening tournament room…</b></div>';
  const tournament = tournamentsCache.find(t => t.id === selectedTournamentId);
  const [teamRes, scheduleRes, resultRes] = await Promise.all([
    db.from("teams").select("id,team_name,captain_name,whatsapp,logo_url,players,status,payment_status,created_at").eq("tournament_id",selectedTournamentId).order("created_at",{ascending:true}),
    db.from("tournament_match_schedule").select("id,match_no,map_name,scheduled_at,status,notes,stage_name").eq("tournament_id",selectedTournamentId).order("scheduled_at"),
    db.from("match_results").select("id,match_no,map_name,stage_name,team_id,placement,team_kills,placement_points,is_published,is_locked").eq("tournament_id",selectedTournamentId)
  ]);
  const error = teamRes.error || scheduleRes.error || resultRes.error;
  if (error) {
    host.innerHTML = '<div class="card"><b>Room could not be loaded</b><p class="muted">'+esc(error.message)+'</p><button class="btn btn-outline" type="button" onclick="loadTournamentRoomDirector()">Retry</button></div>';
    return;
  }
  const teams = teamRes.data || [], fixtures = scheduleRes.data || [], results = resultRes.data || [];
  scheduleCache = fixtures;
  const approved = teams.filter(t=>t.status==="approved"), pending=teams.filter(t=>t.status==="pending");
  const players = teams.reduce((n,t)=>n+(Array.isArray(t.players)?t.players.length:0),0);
  const roomName = tournament?.tournament_name || "Tournament Room";
  const status = tournament?.is_active ? "ACTIVE" : "INACTIVE";
  const fixtureRows = fixtures.map(f => '<div class="ng-room-fixture"><div class="ng-room-fixture-no">M' + Number(f.match_no) + '</div><div class="ng-room-fixture-main"><b>' + esc(f.map_name) + '</b><small>' + esc(formatScheduleDate(f.scheduled_at)) + (f.notes ? ' · ' + esc(f.notes) : '') + '</small></div><span class="ng-room-pill">' + esc(f.status || "scheduled") + '</span><button class="btn btn-outline mini" type="button" onclick="openResultForFixture(\'' + f.id + '\')">Enter result</button></div>').join("");
  const teamCards = teams.map(t=>{
    const roster = Array.isArray(t.players)?t.players:[];
    const rosterHtml = roster.map((p,i)=>'<div class="ng-room-player"><span class="ng-room-player-no">'+(i+1)+'</span><span><b>'+esc(p.name||"Player "+(i+1))+'</b><small>'+esc(p.role||"Player")+(p.uid||p.player_uid?' · UID '+esc(p.uid||p.player_uid):'')+'</small></span></div>').join("");
    return '<article class="ng-room-team"><div class="ng-room-team-top"><div class="ng-room-team-identity">'+(t.logo_url?'<img src="'+esc(t.logo_url)+'" alt="">':'<span class="ng-room-team-monogram">'+esc((t.team_name||"T").slice(0,2).toUpperCase())+'</span>')+'<span><b>'+esc(t.team_name)+'</b><small>'+esc(t.captain_name||"Captain not set")+'</small></span></div><span class="ng-room-pill '+esc(t.status)+'">'+esc(t.status)+'</span></div><div class="ng-room-team-meta"><span>Payment: '+esc(t.payment_status||"pending")+'</span><span>'+roster.length+' roster slots</span></div><div class="ng-room-roster">'+(rosterHtml||'<small class="muted">No player roster added.</small>')+'</div><div class="ng-room-team-actions"><button class="btn btn-outline mini" type="button" onclick="showTeam(\''+t.id+'\')">Details</button><button class="btn btn-outline mini" type="button" onclick="editTeam(\''+t.id+'\')">Edit roster</button>'+(t.status==="pending"?'<button class="btn mini" type="button" onclick="approveTeam(\''+t.id+'\')">Approve</button>':'')+'</div></article>';
  }).join("");
  host.innerHTML = '<div class="ng-room-hero"><div><p class="eyebrow">TOURNAMENT OPERATIONS</p><h2>'+esc(roomName)+'</h2><p class="muted">Room & rosters director · '+status+'</p></div><div class="ng-room-hero-actions"><button class="btn btn-outline mini" type="button" onclick="loadTournamentRoomDirector()">Refresh room</button><button class="btn mini" type="button" onclick="document.querySelector(\'[data-tab=teamsTab]\').click()">Manage registrations</button></div></div><div class="ng-room-stats"><div><small>Registered teams</small><b>'+teams.length+' <i>/ '+Number(tournament?.total_slots||0)+'</i></b></div><div><small>Approved squads</small><b>'+approved.length+'</b></div><div><small>Awaiting review</small><b>'+pending.length+'</b></div><div><small>Players listed</small><b>'+players+'</b></div><div><small>Fixtures</small><b>'+fixtures.length+'</b></div><div><small>Result entries</small><b>'+results.length+'</b></div></div><div class="ng-room-columns"><section class="ng-room-section"><div class="ng-room-section-head"><div><p class="eyebrow">SQUAD DIRECTORY</p><h3>Teams & rosters</h3></div><span class="ng-room-count">'+teams.length+' TEAMS</span></div><input class="ng-room-search" type="search" placeholder="Search team or captain…" oninput="filterRoomTeams(this.value)"><div id="ngRoomTeamGrid" class="ng-room-team-grid">'+(teamCards||'<div class="card empty">No teams registered yet.</div>')+'</div></section><aside class="ng-room-side"><section class="ng-room-section"><div class="ng-room-section-head"><div><p class="eyebrow">MATCH OPERATIONS</p><h3>Fixture schedule</h3></div><span class="ng-room-count">'+fixtures.length+'</span></div><div class="ng-room-fixtures">'+(fixtureRows||'<p class="muted">No fixtures scheduled yet. Add them from tournament setup.</p>')+'</div></section><section class="ng-room-section ng-room-result-summary"><p class="eyebrow">RESULTS CONTROL</p><h3>Match publication</h3><div class="ng-room-result-grid"><div><b>'+results.filter(r=>r.is_published).length+'</b><small>Published</small></div><div><b>'+results.filter(r=>!r.is_published).length+'</b><small>Draft</small></div><div><b>'+results.filter(r=>r.is_locked).length+'</b><small>Locked</small></div></div><button class="btn btn-outline mini" type="button" onclick="document.querySelector(\'[data-tab=matchTab]\').click()">Open match controls</button></section></aside></div>';
  window.filterRoomTeams = query => {
    const q=String(query||"").trim().toLowerCase();
    host.querySelectorAll(".ng-room-team").forEach(card=>{card.hidden=!card.textContent.toLowerCase().includes(q);});
  };
};

window.openResultForFixture = fixtureId => {
  const fixture = scheduleCache.find(item => item.id === fixtureId);
  if (!fixture) {
    showAdminToast("Fixture not found. Refresh the room and try again.", "error");
    return;
  }
  const select = $("#resultFixtureSelect");
  if (!select) return;
  if (![...select.options].some(option => option.value === fixture.id)) {
    const option = document.createElement("option");
    option.value = fixture.id;
    option.textContent = "Match " + fixture.match_no + " · " + fixture.map_name;
    select.appendChild(option);
  }
  select.value = fixture.id;
  if($("#resultStageSelect"))$("#resultStageSelect").value=fixture.stage_name||"Main Stage";
  $("#resultMatchNo").value = fixture.match_no;
  $("#resultMapSelect").value = fixture.map_name;
  document.querySelector('[data-tab="matchTab"]')?.click();
  $("#resultTeamSelect")?.focus();
  showAdminToast("Fixture loaded. Select a team and enter its result.", "success");
};

/* ADMIN DATA BACKUP */
window.downloadFullBackup = async () => {
  if (!ready()) return;
  const button = $("#downloadBackupBtn");
  const status = $("#backupMsg");
  if (button) button.disabled = true;
  msg(status, "Preparing a complete backup…");

  try {
    if (!await isAdmin()) throw new Error("Only an authorized admin can download backups.");

    const tableNames = [
      "tournaments",
      "teams",
      "tournament_settings",
      "tournament_match_schedule",
      "match_results",
      "match_result_edit_history",
      "deleted_match_results",
      "match_result_lock_history",
      "tournament_activity_log",
      "match_live_sessions"
    ];
    const backup = {
      app: "NEXT GEN Tournament Hub",
      format_version: 1,
      exported_at: new Date().toISOString(),
      note: "Private admin backup. Contains registration and payment-related information.",
      tables: {}
    };

    for (const tableName of tableNames) {
      const rows = [];
      let offset = 0;
      const pageSize = 1000;

      while (true) {
        const { data, error } = await db
          .from(tableName)
          .select("*")
          .order("id", { ascending: true })
          .range(offset, offset + pageSize - 1);

        if (error) throw new Error("Could not back up " + tableName + ": " + error.message);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
        offset += pageSize;
      }

      backup.tables[tableName] = rows;
    }

    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    link.href = url;
    link.download = "next-gen-tournament-backup-" + stamp + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    const totalRows = Object.values(backup.tables).reduce((sum, rows) => sum + rows.length, 0);
    msg(status, "Backup downloaded. " + totalRows + " records across " + tableNames.length + " tables.");
  } catch (error) {
    console.error(error);
    msg(status, error.message || "Backup failed. No data was changed.", true);
  } finally {
    if (button) button.disabled = false;
  }
};

/* TOURNAMENT ACTIVITY LOG */
window.loadTournamentActivity = async () => {
  const host = $("#tournamentActivityList");
  if (!host) return;
  if (!selectedTournamentId) {
    host.textContent = "Select a tournament to view its activity.";
    return;
  }
  host.textContent = "Loading activity…";
  const { data, error } = await db.from("tournament_activity_log")
    .select("id,action,summary,actor_email,created_at")
    .eq("tournament_id", selectedTournamentId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    host.textContent = "Could not load activity: " + error.message;
    return;
  }
  host.innerHTML = (data || []).map(item => {
    const when = new Date(item.created_at).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" });
    return `<div class="admin-row">
      <div><b>${esc(item.summary)}</b>
        <small>${esc(item.action.replaceAll("_", " "))} • ${esc(item.actor_email || "System / unknown admin")} • ${esc(when)}</small>
      </div>
    </div>`;
  }).join("") || '<p class="empty">No activity recorded for this tournament yet. New registrations, reviews, schedule and result changes will appear here.</p>';
};

/* RESULT PUBLISH CONTROL */
window.setMatchResultsPublished = async (matchNo, mapName, publish) => {
  if (!ready() || !selectedTournamentId) return;
  const action = publish ? "publish" : "unpublish";
  if (!await askConfirmation((publish ? "Publish" : "Unpublish") + " all results for Match " + matchNo + " • " + mapName + "?")) return;
  const { data, error } = await db.from("match_results")
    .update({ is_published: publish })
    .eq("tournament_id", selectedTournamentId)
    .eq("match_no", Number(matchNo))
    .eq("map_name", mapName)
    .select("id");
  if (error) {
    alert("Could not " + action + " match results: " + error.message);
    return;
  }
  if (!data || !data.length) {
    alert("No results were updated. Check admin permissions and try again.");
    return;
  }
  await loadAdmin();
  await loadPublic();
  alert("Match " + matchNo + " results " + (publish ? "published" : "unpublished") + ".");
};

/* RESULT LOCK CONTROL */
window.setMatchResultsLocked = async (matchNo, mapName, lock) => {
  if (!ready() || !selectedTournamentId) return;
  const action = lock ? "lock" : "unlock";
  if (!await askConfirmation((lock ? "Lock" : "Unlock") + " all results for Match " + matchNo + " • " + mapName + "?")) return;
  const { data, error } = await db.from("match_results")
    .update({ is_locked: lock })
    .eq("tournament_id", selectedTournamentId)
    .eq("match_no", Number(matchNo))
    .eq("map_name", mapName)
    .select("id");
  if (error) {
    alert("Could not " + action + " match results: " + error.message);
    return;
  }
  if (!data || !data.length) {
    alert("No results were updated. Check admin permissions and try again.");
    return;
  }
  await loadAdmin();
  alert("Match " + matchNo + " results " + (lock ? "locked" : "unlocked") + ".");
};

window.viewMatchLockHistory = async (matchNo, mapName) => {
  if (!ready() || !selectedTournamentId) return;
  const { data, error } = await db.from("match_result_lock_history")
    .select("action,changed_by_email,changed_at")
    .eq("tournament_id", selectedTournamentId)
    .eq("match_no", Number(matchNo))
    .eq("map_name", mapName)
    .order("changed_at", { ascending: false })
    .limit(50);
  if (error) {
    alert("Could not load lock history: " + error.message);
    return;
  }
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.innerHTML = `<div class="modal-card" style="max-width:620px;max-height:80vh;overflow:auto">
    <button class="modal-close" type="button">&times;</button>
    <h2>Match ${Number(matchNo)} • Lock History</h2>
    <div class="admin-list">${(data || []).map(item => `
      <div class="admin-row"><div><b>${item.action === "LOCK" ? "Locked" : "Unlocked"}</b>
        <small>${esc(item.changed_by_email || "Admin account")} • ${esc(new Date(item.changed_at).toLocaleString())}</small>
      </div></div>`).join("") || '<p class="empty">No lock history yet.</p>'}</div>
  </div>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector(".modal-close").onclick = close;
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
};

/* TOURNAMENT MATCH SCHEDULE */
function formatScheduleDate(value) { return new Date(value).toLocaleString('en-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }); }
async function loadPublicSchedule(tournamentId) {
  return publicSchedulesByTournament[tournamentId] || [];
}
window.loadAdminSchedule = async () => {
 if (!selectedTournamentId) { scheduleCache=[]; return; }
 const {data,error}=await db.from('tournament_match_schedule').select('*').eq('tournament_id',selectedTournamentId).order('scheduled_at');
 if(error){console.error(error.message);return;}
 scheduleCache=data||[];
 const fixtureSelect=$('#resultFixtureSelect');
 if(fixtureSelect){
  const previous=fixtureSelect.value;
  fixtureSelect.innerHTML='<option value="">Manual entry (no fixture)</option>'+scheduleCache.filter(x=>x.status==='published').map(x=>'<option value="'+x.id+'" data-stage="'+esc(x.stage_name||"Main Stage")+'"> '+esc(x.stage_name||"Main Stage")+' • Match '+Number(x.match_no)+' • '+esc(x.map_name)+' • '+esc(formatScheduleDate(x.scheduled_at))+'</option>').join('');
  const stageSelect=$('#resultStageSelect');
  if(stageSelect){const names=[...new Set((tournamentsCache.find(t=>t.id===selectedTournamentId)?.stage_config||[]).map(x=>typeof x==="string"?x:x.name).filter(Boolean))];stageSelect.innerHTML=[...new Set(["Main Stage",...names,...scheduleCache.map(x=>x.stage_name).filter(Boolean)])].map(s=>'<option value="'+esc(s)+'">'+esc(s)+'</option>').join('');}
  if(scheduleCache.some(x=>x.id===previous&&x.status==='published'))fixtureSelect.value=previous;
 }
};
/* PAYMENT VERIFICATION */

window.verifyPayment = async (id, status) => {
  if (!ready()) return;

  const label = status === "approved" || status === "verified" ? "Verify" : "Reject";

  if (!await askConfirmation(`${label} this payment?`)) return;

  const dbStatus = status === "verified" ? "approved" : status;

  const { error } = await db
    .from("teams")
    .update({ payment_status: dbStatus })
    .eq("id", id);

  if (error) {
    alert(error.message);
    return;
  }

  alert(dbStatus === "approved" ? "Payment verified successfully." : "Payment status updated.");
  await loadAdmin();
};

/* APPROVE TEAM */

window.approveTeam = async id => {
  if (!ready()) return;
  if (!await askConfirmation("Approve this team?")) return;

  const { error } = await db
    .from("teams")
    .update({ status: "approved" })
    .eq("id", id);

  if (error) {
    alert(error.message);
    return;
  }

  await loadAdmin();
  await loadPublic();
};

/* REJECT TEAM */

window.rejectTeam = async id => {
  if (!ready()) return;
  if (!await askConfirmation("Reject this team registration?")) return;

  const { error } = await db
    .from("teams")
    .update({ status: "rejected" })
    .eq("id", id);

  if (error) {
    alert(error.message);
    return;
  }

  await loadAdmin();
  await loadPublic();
};

/* TEAM DETAILS */

window.showTeam = async id => {
  const { data, error } = await db
    .from("teams")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    alert(error.message);
    return;
  }

  document.querySelector("#teamDetailsModal")?.remove();

  const safeImage = url => {
    if (!url) return "";

    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" ? esc(url) : "";
    } catch {
      return "";
    }
  };

  const players = Array.isArray(data.players) ? data.players : [];

  const modal = document.createElement("div");
  modal.id = "teamDetailsModal";

  modal.innerHTML = `
    <div class="td-overlay">
      <div class="td-box">

        <button class="td-close" type="button">&times;</button>

        <div class="td-header">
          <img
            class="td-logo"
            src="${safeImage(data.logo_url) || placeholder()}"
            alt="Team Logo"
          >

          <div>
            <h2>${esc(data.team_name)}</h2>
            <p>Team Registration Details</p>
          </div>
        </div>

        <h3>Team Information</h3>

        <div class="td-grid">
          <div><small>Team Name</small><b>${esc(data.team_name)}</b></div>
          <div><small>Captain Name</small><b>${esc(data.captain_name)}</b></div>
          <div><small>WhatsApp Number</small><b>${esc(data.whatsapp)}</b></div>
          <div><small>Registration</small><b>${esc(data.status)}</b></div>
        </div>

        <h3>Payment Information</h3>

        <div class="td-grid">
          <div><small>Sender Number</small><b>${esc(data.payment_sender || "Not provided")}</b></div>
          <div><small>Transaction ID</small><b>${esc(data.payment_trxid || "Not provided")}</b></div>
          <div><small>Payment Status</small><b>${esc(data.payment_status || "Pending")}</b></div>
        </div>

        <h3>Player Roster</h3>

        <div class="td-players">
          ${players.length ? players.map((p, i) => `
            <div class="td-player">
              <img
                src="${safeImage(p.photo_url) || placeholder()}"
                alt="Player"
              >

              <div>
                <b>${esc(p.name || "Unknown Player")}</b>
                <small>${esc(p.role || (i === 4 ? "Substitute" : "Main"))}</small>
              </div>
            </div>
          `).join("") : "<p>No player information found.</p>"}
        </div>

        <h3>Additional Notes</h3>

        <div class="td-notes">
          ${esc(data.notes || "No additional notes")}
        </div>

        <div class="td-footer">
          <button type="button" class="btn btn-outline td-close-btn">
            Close
          </button>
        </div>

      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const close = () => modal.remove();

  modal.querySelector(".td-close").onclick = close;
  modal.querySelector(".td-close-btn").onclick = close;

  modal.querySelector(".td-overlay").onclick = e => {
    if (e.target.classList.contains("td-overlay")) close();
  };

  modal.querySelectorAll("img").forEach(img => {
    img.onerror = () => {
      img.src = placeholder();
    };
  });
};

/* ADD AND EDIT TEAM */

window.addTeam = () => {
  if (!selectedTournamentId) {
    alert("Select a tournament first.");
    return;
  }

  openTeamEditor();
};

window.editTeam = id => openTeamEditor(id);

async function openTeamEditor(id = null) {
  if (!ready()) return;

  let team = null;

  if (id) {
    const { data, error } = await db
      .from("teams")
      .select("*")
      .eq("id", id)
      .single();

    if (error) {
      alert(error.message);
      return;
    }

    team = data;
  }

  document.querySelector("#teamEditorModal")?.remove();

  const players = Array.isArray(team?.players)
    ? team.players
    : [];

  const modal = document.createElement("div");
  modal.id = "teamEditorModal";
  modal.className = "modal";

  modal.innerHTML = `
    <div class="modal-card">
      <button class="modal-close" type="button">&times;</button>

      <h2>${team ? "Edit Team" : "Add New Team"}</h2>

      <form id="teamEditorForm" class="form-grid">

        <label class="full">
          Team Name
          <input name="teamName" required maxlength="60"
            value="${esc(team?.team_name || "")}">
        </label>

        <label>
          Captain Name
          <input name="captain" required maxlength="60"
            value="${esc(team?.captain_name || "")}">
        </label>

        <label>
          WhatsApp Number
          <input name="whatsapp" required
            value="${esc(team?.whatsapp || "")}">
        </label>

        <label class="full">
          Team Logo
          <input type="file" name="logo" accept="image/*">
        </label>

        <h3 class="full">Players</h3>

        ${Array.from({ length: 5 }, (_, i) => {
          const p = players[i] || {};

          return `
            <div class="player-input full">
              <label>
                ${i === 4 ? "Substitute" : "Player " + (i + 1)}
                <input name="player${i + 1}" ${i < 4 ? "required" : ""} maxlength="35" value="${esc(p.name || "")}">
              </label>
              <label>Player UID (Optional)
                <input name="uid${i + 1}" maxlength="30" value="${esc(p.uid || "")}" placeholder="Leave blank if unavailable">
              </label>
              <label>
                Player Photo
                <input
                  type="file"
                  name="photo${i + 1}"
                  accept="image/*"
                >
              </label>
            </div>
          `;
        }).join("")}

        <label>
          Payment Sender Number
          <input name="senderNumber"
            value="${esc(team?.payment_sender || "")}">
        </label>

        <label>
          Transaction ID
          <input name="trxId"
            value="${esc(team?.payment_trxid || "")}">
        </label>

        <label class="full">
          Notes
          <textarea name="notes">${esc(team?.notes || "")}</textarea>
        </label>

        ${team ? "" : `
          <label>
            Registration Status
            <select name="status">
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
            </select>
          </label>

          <label>
            Payment Status
            <select name="paymentStatus">
              <option value="pending">Pending</option>
              <option value="approved">Approved / Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
        `}

        <div class="full form-msg" id="teamEditorMsg"></div>

        <div class="full hero-actions">
          <button class="btn" type="submit">
            ${team ? "Save Changes" : "Add Team"}
          </button>

          <button class="btn btn-outline close-editor" type="button">
            Cancel
          </button>
        </div>

      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const close = () => modal.remove();

  modal.querySelector(".modal-close").onclick = close;
  modal.querySelector(".close-editor").onclick = close;

  modal.addEventListener("click", e => {
    if (e.target === modal) close();
  });

  const form = modal.querySelector("#teamEditorForm");

  form.addEventListener("submit", async e => {
    e.preventDefault();

    const fd = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');
    const message = $("#teamEditorMsg");

    btn.disabled = true;
    msg(message, "Saving team information...");

    try {
      let logoUrl = team?.logo_url || null;

      const logoFile = fd.get("logo");

      if (logoFile?.size) {
        logoUrl = await uploadImage(
          logoFile,
          `logos/${Date.now()}`
        );
      }

      const updatedPlayers = [];

      for (let i = 1; i <= 5; i++) {
        const name = String(fd.get("player" + i) || "").trim();
        const file = fd.get("photo" + i);

        const uid = String(fd.get("uid" + i) || "").trim();
        if (name || uid) {
          let photoUrl = players[i - 1]?.photo_url || null;

          if (file?.size) {
            photoUrl = await uploadImage(
              file,
              `players/${Date.now()}-${i}`
            );
          }

          updatedPlayers.push({
            name,
            uid,
            photo_url: photoUrl,
            role: i === 5 ? "Substitute" : "Main"
          });
        }
      }

      const payload = {
        team_name: String(fd.get("teamName")).trim(),
        captain_name: String(fd.get("captain")).trim(),
        whatsapp: String(fd.get("whatsapp")).trim(),
        logo_url: logoUrl,
        players: updatedPlayers,
        payment_sender: String(fd.get("senderNumber") || "").trim(),
        payment_trxid: String(fd.get("trxId") || "").trim(),
        notes: String(fd.get("notes") || "").trim()
      };

      let result;

      if (team) {
        result = await db
          .from("teams")
          .update(payload)
          .eq("id", id);
      } else {
        if (!selectedTournamentId) {
          throw new Error("Select a tournament first.");
        }

        payload.tournament_id = selectedTournamentId;
        payload.status = fd.get("status");
        payload.payment_status = fd.get("paymentStatus");

        result = await db
          .from("teams")
          .insert(payload);
      }

      if (result.error) throw result.error;

      alert(team ? "Team updated successfully!" : "New team added!");

      close();

      await loadAdmin();
      await loadPublic();

    } catch (error) {
      console.error(error);
      msg(message, error.message || "Something went wrong.", true);
    } finally {
      btn.disabled = false;
    }
  });
}

/* MATCH RESULT EDIT HISTORY */
window.viewResultHistory = async id => {
  if (!ready()) return;

  const { data: entries, error } = await db
    .from("match_result_edit_history")
    .select("id, old_data, new_data, changed_by_email, changed_at")
    .eq("result_id", id)
    .order("changed_at", { ascending: false })
    .limit(50);

  if (error) {
    alert("Could not load edit history: " + error.message);
    return;
  }

  const modal = document.createElement("div");
  modal.className = "modal";
  modal.id = "resultHistoryModal";

  const formatValue = value => {
    if (value === null || value === undefined) return "—";
    if (typeof value === "object") return JSON.stringify(value, null, 2);
    return String(value);
  };

  const changesFor = entry => {
    const before = entry.old_data || {};
    const after = entry.new_data || {};
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    return keys.filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  };

  modal.innerHTML = `
    <div class="modal-card" style="max-width:760px;max-height:85vh;overflow:auto">
      <button class="modal-close" type="button">&times;</button>
      <h2>Match Result Edit History</h2>
      <div class="admin-list">
        ${(entries || []).map(entry => {
          const keys = changesFor(entry);
          return `
            <div class="admin-row" style="display:block;margin:12px 0">
              <b>${esc(new Date(entry.changed_at).toLocaleString())}</b>
              <small style="display:block;margin:5px 0 10px;color:var(--muted)">
                Edited by: ${esc(entry.changed_by_email || "Admin account")}
              </small>
              <button class="btn btn-outline mini restore-history-version" type="button" data-entry-index="${entries.indexOf(entry)}">Restore version from this edit</button>
              ${keys.map(key => `
                <div style="padding:9px 0;border-top:1px solid var(--line)">
                  <b>${esc(key.replace(/_/g, " "))}</b>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:7px">
                    <div style="min-width:0">
                      <small>Before</small>
                      <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;margin:4px 0">${esc(formatValue(entry.old_data?.[key]))}</pre>
                    </div>
                    <div style="min-width:0">
                      <small>After</small>
                      <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;margin:4px 0">${esc(formatValue(entry.new_data?.[key]))}</pre>
                    </div>
                  </div>
                </div>
              `).join("")}
            </div>
          `;
        }).join("") || '<p>No edits have been recorded for this result yet.</p>'}
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector(".modal-close").onclick = close;

  modal.querySelectorAll(".restore-history-version").forEach(button => {
    button.addEventListener("click", async () => {
      const entry = entries[Number(button.dataset.entryIndex)];
      const snapshot = entry?.old_data;

      if (!snapshot || !snapshot.team_id || !snapshot.match_no ||
          !snapshot.map_name || snapshot.placement == null ||
          snapshot.team_kills == null || snapshot.placement_points == null ||
          !Array.isArray(snapshot.player_kills)) {
        alert("This history version is incomplete and cannot be restored safely.");
        return;
      }

      const when = new Date(entry.changed_at).toLocaleString();
      if (!await askConfirmation("Restore the result to the version saved before the edit on " + when +
        "? The current result will also be saved in History.")) return;

      button.disabled = true;
      button.textContent = "Restoring…";

      const restorePayload = {
        team_id: snapshot.team_id,
        match_no: Number(snapshot.match_no),
        map_name: snapshot.map_name,
        placement: Number(snapshot.placement),
        team_kills: Number(snapshot.team_kills),
        placement_points: Number(snapshot.placement_points),
        player_kills: snapshot.player_kills,
        is_published: false
      };

      const { error: restoreError } = await db
        .from("match_results")
        .update(restorePayload)
        .eq("id", id);

      if (restoreError) {
        alert("Restore failed: " + restoreError.message);
        button.disabled = false;
        button.textContent = "Restore version from this edit";
        return;
      }

      close();
      await loadAdmin();
      await loadPublic();
      alert("Previous result restored. The version replaced by this restore is saved in History.");
      await window.viewResultHistory(id);
    });
  });

  modal.addEventListener("click", event => {
    if (event.target === modal) close();
  });
};

async function validateUniqueMatchResult(payload, excludeId = null) {
  let query = db
    .from("match_results")
    .select("id, team_id, placement")
    .eq("tournament_id", payload.tournament_id)
    .eq("match_no", payload.match_no)
    .eq("map_name", payload.map_name)
    .eq("stage_name", payload.stage_name || "Main Stage");

  if (excludeId) query = query.neq("id", excludeId);

  const { data, error } = await query;
  if (error) return error.message;

  if ((data || []).some(row => row.team_id === payload.team_id)) {
    return "This team already has a result for this match and map.";
  }

  if ((data || []).some(row => Number(row.placement) === Number(payload.placement))) {
    return "This placement is already assigned in this match and map.";
  }

  return null;
}

/* EDIT MATCH RESULT */
window.editResult = async id => {
  if (!ready()) return;

  const { data: result, error } = await db
    .from("match_results")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    alert(error.message);
    return;
  }
  if (result.is_locked) {
    alert("This match result is locked. Unlock the match before editing it.");
    return;
  }

  const teams = adminTeamsCache.filter(t => t.status !== "rejected");
  if (!teams.length) {
    alert("No teams available for this tournament.");
    return;
  }

  const modal = document.createElement("div");
  modal.id = "editResultModal";
  modal.className = "modal";

  const teamOptions = teams.map(t =>
    `<option value="${esc(t.id)}" ${t.id === result.team_id ? "selected" : ""}>${esc(t.team_name)}</option>`
  ).join("");

  modal.innerHTML = `
    <div class="modal-card">
      <button class="modal-close" type="button">&times;</button>
      <h2>Edit Match Result</h2>
      <form id="editResultForm" class="form-grid">
        <label>Team
          <select name="teamId" required>${teamOptions}</select>
        </label>
        <label>Match Number
          <input name="matchNo" type="number" min="1" required value="${Number(result.match_no)}">
        </label>
        <label>Map
          <input name="map" required maxlength="50" value="${esc(result.map_name || "")}">
        </label>
        <label>Placement
          <input name="placement" type="number" min="1" required value="${Number(result.placement)}">
        </label>
        <label>Team Kills
          <input name="kills" type="number" min="0" required value="${Number(result.team_kills)}">
        </label>
        <label>Placement Points
          <input name="placementPoints" type="number" min="0" required value="${Number(result.placement_points)}">
        </label>
        <div class="full">
          <h3>Player Kills</h3>
          <div id="editPlayerKillsInputs"></div>
        </div>
        <div class="full form-msg" id="editResultMsg"></div>
        <div class="full hero-actions">
          <button class="btn" type="submit">Save Changes</button>
          <button class="btn btn-outline close-editor" type="button">Cancel</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector(".modal-close").onclick = close;
  modal.querySelector(".close-editor").onclick = close;
  modal.addEventListener("click", e => {
    if (e.target === modal) close();
  });

  const form = modal.querySelector("#editResultForm");
  const renderPlayerKills = (teamId, previous = []) => {
    const team = teams.find(t => t.id === teamId);
    const players = team?.players || [];
    $("#editPlayerKillsInputs").innerHTML = players.map((p, i) => {
      const old = previous.find(x =>
        (p.uid && (x.player_uid || x.uid) === p.uid) ||
        (p.name && (x.player_name || x.name) === p.name)
      );
      return `
        <label style="display:block;margin:8px 0">
          ${esc(p.name || "Player " + (i + 1))} kills
          <input name="playerKill${i}" type="number" min="0" value="${Number(old?.kills || 0)}"
            data-player="${esc(p.name || "")}" data-uid="${esc(p.uid || "")}">
        </label>
      `;
    }).join("") || "<p>No player roster found for this team.</p>";
  };

  renderPlayerKills(result.team_id, result.player_kills || []);
  form.elements.teamId.addEventListener("change", () => {
    renderPlayerKills(form.elements.teamId.value, []);
  });

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    const message = $("#editResultMsg");
    const player_kills = [...$("#editPlayerKillsInputs").querySelectorAll("input")].map(x => ({
      player_name: x.dataset.player,
      player_uid: x.dataset.uid || "",
      kills: Number(x.value || 0)
    }));
    const teamKills = Number(form.elements.kills.value);
    const total = player_kills.reduce((sum, p) => sum + p.kills, 0);

    if (total !== teamKills) {
      msg(message, `Player kills total (${total}) must equal team kills (${teamKills}).`, true);
      return;
    }

    btn.disabled = true;
    msg(message, "Saving changes...");
    const payload = {
      tournament_id: result.tournament_id,
      team_id: form.elements.teamId.value,
      match_no: Number(form.elements.matchNo.value),
      map_name: form.elements.map.value.trim(),
      placement: Number(form.elements.placement.value),
      team_kills: teamKills,
      placement_points: Number(form.elements.placementPoints.value),
      player_kills,
      is_published: false
    };

    try {
      const duplicateError = await validateUniqueMatchResult(payload, id);
      if (duplicateError) throw new Error(duplicateError);

      const { error: updateError } = await db
        .from("match_results")
        .update(payload)
        .eq("id", id);
      if (updateError) throw updateError;
      alert("Match result updated successfully!");
      close();
      await loadAdmin();
      await loadPublic();
    } catch (err) {
      msg(message, err.message || "Could not update result.", true);
    } finally {
      btn.disabled = false;
    }
  });
};

/* DELETED MATCH RESULTS / TRASH */
window.loadDeletedResults = async () => {
  if (!ready()) return;
  const target = $("#deletedResultsList");
  if (!target) return;
  target.textContent = "Loading deleted results…";

  let query = db
    .from("deleted_match_results")
    .select("id, result_id, tournament_id, result_snapshot, deleted_by_email, deleted_at")
    .is("restored_at", null)
    .order("deleted_at", { ascending: false })
    .limit(100);

  if (selectedTournamentId) query = query.eq("tournament_id", selectedTournamentId);

  const { data, error } = await query;
  if (error) {
    target.textContent = "Could not load deleted results: " + error.message;
    return;
  }

  target.innerHTML = (data || []).map(item => {
    const r = item.result_snapshot || {};
    const team = adminTeamsCache.find(t => t.id === r.team_id);
    return `
      <div class="admin-row">
        <div>
          <b>Match ${Number(r.match_no)} • ${esc(r.map_name || "")} • ${esc(team?.team_name || "Deleted team")}</b>
          <small>Placement ${Number(r.placement)} • ${Number(r.team_kills)} kills • ${esc(item.deleted_by_email || (item.deleted_by ? "Admin ID: " + item.deleted_by : "Admin not recorded"))}</small>
          <small style="display:block;color:var(--muted)">Deleted: ${esc(new Date(item.deleted_at).toLocaleString())}</small>
        </div>
        <div class="admin-actions">
          <button class="btn btn-outline mini restore-deleted-result" data-id="${Number(item.id)}" type="button">Restore</button>
        </div>
      </div>
    `;
  }).join("") || "No deleted results.";

  target.querySelectorAll(".restore-deleted-result").forEach(button => {
    button.addEventListener("click", async () => {
      if (!await askConfirmation("Restore this deleted match result? It will return to the results list.")) return;
      button.disabled = true;
      button.textContent = "Restoring…";
      const { error: restoreError } = await db.rpc("restore_deleted_match_result", {
        p_deleted_id: Number(button.dataset.id)
      });
      if (restoreError) {
        alert("Restore failed: " + restoreError.message);
        button.disabled = false;
        button.textContent = "Restore";
        return;
      }
      const { data: archived } = await db.from("deleted_match_results")
        .select("result_snapshot").eq("id", Number(button.dataset.id)).maybeSingle();
      const restoredFixtureId = archived?.result_snapshot?.fixture_id;
      if (restoredFixtureId) {
        const { error: fixtureError } = await db.from("tournament_match_schedule")
          .update({ status: "completed" }).eq("id", restoredFixtureId);
        if (fixtureError) console.error("Result restored, fixture status update failed:", fixtureError.message);
      }
      await loadAdmin();
      await loadPublic();
      await loadDeletedResults();
      alert("Match result restored successfully.");
    });
  });
};

/* DELETE MATCH RESULT */

window.deleteResult = async id => {
  // Require an authenticated admin session so the audit trigger can capture auth.uid() and email.
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) {
    alert("Admin session is not active. Please log in again before deleting a result.");
    return;
  }
  const { data: adminRecord, error: adminError } = await db
    .from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminError || !adminRecord) {
    alert("This account is not verified as an admin. No result was deleted.");
    return;
  }
  if (!await askConfirmation("Delete this result?")) return;

  const { data: resultToDelete } = await db.from("match_results")
    .select("fixture_id").eq("id", id).maybeSingle();

  const { error } = await db
    .from("match_results")
    .delete()
    .eq("id", id);

  if (error) {
    alert(error.message);
    return;
  }

  if (resultToDelete?.fixture_id) {
    const { count } = await db.from("match_results").select("id", { count: "exact", head: true })
      .eq("fixture_id", resultToDelete.fixture_id);
    if (!count) await db.from("tournament_match_schedule").update({ status: "published" }).eq("id", resultToDelete.fixture_id);
  }

  await loadAdmin();
  await loadPublic();
};

/* LOGOUT */

$("#logoutBtn").onclick = async () => {
  await db.auth.signOut();

  $("#adminPanel").classList.add("hidden");
  document.body.classList.remove("organizer-authenticated");
  $("#adminLogin").classList.remove("hidden");
};

/* PLAYER KILLS */

$("#resultTeamSelect").addEventListener("change", () => {
  const team = adminTeamsCache.find(
    t => t.id === $("#resultTeamSelect").value
  );

  $("#playerKillsInputs").innerHTML = (team?.players || [])
    .map((p, i) => `
      <label>
        ${esc(p.name)} kills

        <input
          name="pk${i}"
          type="number"
          min="0"
          value="0"
          data-player="${esc(p.name)}"
          data-uid="${esc(p.uid || "")}"
        >
      </label>
    `).join("");
});

/* MATCH RESULT */
$('#resultFixtureSelect')?.addEventListener('change', e => {
 const fixture = scheduleCache.find(x => x.id === e.target.value);
 if (!fixture) { $('#matchForm').elements.stageName.value="Main Stage"; return; }
 $('#resultMatchNo').value = fixture.match_no;
 $('#resultMapSelect').value = fixture.map_name;
 $('#matchForm').elements.stageName.value = fixture.stage_name||"Main Stage";
});


$("#matchForm")?.elements.placement?.addEventListener("input",event=>{
  const selected=tournamentsCache.find(t=>t.id===selectedTournamentId);
  const points=selected?.placement_points_config||{"1":12,"2":9,"3":8,"4":7,"5":6,"6":5,"7":4,"8":3,"9":2,"10":1};
  const place=Number(event.target.value);
  if(Number.isInteger(place)&&place>=1)$("#matchForm").elements.placementPoints.value=String(Number(points[String(place)]||0));
});
$("#matchForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!ready()) return;

  const f = e.currentTarget;
  const fd = new FormData(f);

  const team = adminTeamsCache.find(
    t => t.id === fd.get("teamId")
  );

  if (!team) {
    msg($("#matchMsg"), "Please select an approved team.", true);
    return;
  }

  if (team.tournament_id !== selectedTournamentId) {
    msg($("#matchMsg"), "Team belongs to another tournament.", true);
    return;
  }

  const player_kills = [
    ...$("#playerKillsInputs").querySelectorAll("input")
  ].map(x => ({
    player_name: x.dataset.player,
    player_uid: x.dataset.uid || "",
    kills: Number(x.value || 0)
  }));

  const total = player_kills.reduce((s, p) => s + p.kills, 0);
  const teamKills = Number(fd.get("kills"));

  if (total !== teamKills) {
    msg(
      $("#matchMsg"),
      `Player kills total (${total}) must equal team kills (${teamKills}).`,
      true
    );
    return;
  }

  const payload = {
    tournament_id: selectedTournamentId,
    stage_name: scheduleCache.find(x=>x.id===fd.get("fixtureId"))?.stage_name || String(fd.get("stageName")||"Main Stage"),
    match_no: Number(fd.get("matchNo")),
    map_name: fd.get("map"),
    fixture_id: fd.get("fixtureId") || null,
    team_id: team.id,
    placement: Number(fd.get("placement")),
    team_kills: teamKills,
    placement_points: Number(fd.get("placementPoints")),
    player_kills,
    is_published: true
  };

  if (payload.fixture_id) {
    const fixture = scheduleCache.find(x => x.id === payload.fixture_id && x.status === "published");
    if (!fixture || fixture.tournament_id !== selectedTournamentId || fixture.match_no !== payload.match_no || fixture.map_name !== payload.map_name || (fixture.stage_name||"Main Stage") !== (payload.stage_name||"Main Stage")) {
      msg($("#matchMsg"), "Selected fixture does not match the Match Number and Map.", true);
      return;
    }
  }

  const duplicateError = await validateUniqueMatchResult(payload);
  if (duplicateError) {
    msg($("#matchMsg"), duplicateError, true);
    return;
  }

  const { error } = await db
    .from("match_results")
    .insert(payload);

  if (error) {
    msg($("#matchMsg"), error.message, true);
    return;
  }

  if (payload.fixture_id) {
    const { error: fixtureError } = await db.from("tournament_match_schedule")
      .update({ status: "completed" }).eq("id", payload.fixture_id);
    if (fixtureError) console.error("Result saved, but fixture status update failed:", fixtureError.message);
  }

  f.reset();
  $("#playerKillsInputs").innerHTML = "";

  msg($("#matchMsg"), payload.fixture_id ? "Match result saved and published. Fixture marked Completed." : "Match result saved and published to the public page.");

  await loadAdmin();
  await loadPublic();
});


/* BULK MATCH RESULT ENTRY */
window.openBulkResultEntry = () => {
  if (!ready() || !selectedTournamentId) return;
  const teams = adminTeamsCache.filter(t => t.status === "approved");
  if (!teams.length) { alert("No approved teams are available for this tournament."); return; }
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.id = "bulkResultModal";
  const teamRows = teams.map((team, index) => {
    const players = Array.isArray(team.players) ? team.players : [];
    const playerFields = players.map((p, pi) => '<label class="ng-bulk-player">' + esc(p.name || ("Player " + (pi + 1))) + '<input type="number" min="0" step="1" value="0" data-player-index="' + pi + '" data-player-name="' + esc(p.name || ("Player " + (pi + 1))) + '" data-player-uid="' + esc(p.uid || p.player_uid || "") + '"></label>').join("");
    return '<tr data-team-id="' + esc(team.id) + '"><td><b>' + esc(team.team_name) + '</b><div class="ng-bulk-player-grid">' + (playerFields || '<small>No player roster saved</small>') + '</div></td><td><input class="ng-bulk-placement" type="number" min="1" max="20" step="1" required placeholder="1"></td><td><input class="ng-bulk-kills" type="number" min="0" step="1" value="0" required></td><td><input class="ng-bulk-points" type="number" min="0" step="1" value="0" required></td></tr>';
  }).join("");
  const currentTournament=tournamentsCache.find(t=>t.id===selectedTournamentId);
  const bulkStageNames=[...new Set(["Main Stage",...(currentTournament?.stage_config||[]).map(x=>typeof x==="string"?x:x.name).filter(Boolean),...scheduleCache.map(x=>x.stage_name||"Main Stage")])];
  const bulkStageOptions=bulkStageNames.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join("");
  modal.innerHTML = '<div class="modal-card ng-bulk-modal"><button class="modal-close" type="button">&times;</button><h2>Bulk Match Result Entry</h2><p class="muted">Enter one row per approved squad. Player kills must add up to each team kill total. Results are saved as drafts for review before publishing.</p><form id="ngBulkResultForm" class="form-grid"><label>Stage<select name="stageName">'+bulkStageOptions+'</select></label><label>Match number<input name="matchNo" type="number" min="1" step="1" required></label><label>Map<select name="map" required><option>Bermuda</option><option>Purgatory</option><option>Kalahari</option><option>Alpine</option><option>NexTerra</option><option>Solara</option></select></label><section class="full ng-result-ocr" style="padding:14px;border:1px solid #31577f;border-radius:10px;background:#0e1b2c"><b>Screenshot OCR Assistant</b><p class="muted small">Upload a clear result-table screenshot. OCR will try to identify team names, placement and kills. Review every value; placement points and player kills still need manual confirmation.</p><input id="ngResultScreenshot" type="file" accept="image/png,image/jpeg,image/webp"><button id="ngRunScreenshotOcr" class="btn btn-outline" type="button" style="margin-top:9px">Read screenshot</button><p id="ngOcrStatus" class="form-msg" aria-live="polite"></p><details><summary>Recognized text (check OCR)</summary><pre id="ngOcrText" style="white-space:pre-wrap;max-height:180px;overflow:auto;color:#dcecff;font-size:11px"></pre></details></section><label class="full">Fixture (optional)<select name="fixtureId"><option value="">Manual entry</option>' + scheduleCache.filter(x=>x.status==="published").map(x=>'<option value="' + esc(x.id) + '" data-match="' + Number(x.match_no) + '" data-map="' + esc(x.map_name) + '" data-stage="' + esc(x.stage_name||"Main Stage") + '">' + esc(x.stage_name||"Main Stage") + ' · Match ' + Number(x.match_no) + ' · ' + esc(x.map_name) + '</option>').join("") + '</select></label><div class="full ng-bulk-table-wrap"><table class="ng-bulk-table"><thead><tr><th>Team / Player kills</th><th>Place</th><th>Team kills</th><th>Place pts</th></tr></thead><tbody>' + teamRows + '</tbody></table></div><p class="full form-msg" id="ngBulkResultMsg"></p><div class="full hero-actions"><button class="btn" type="submit">Save all results as drafts</button><button class="btn btn-outline ng-bulk-cancel" type="button">Cancel</button></div></form></div>';
  document.body.appendChild(modal);
  const close=()=>modal.remove();
  modal.querySelector(".modal-close").onclick=close;
  modal.querySelector(".ng-bulk-cancel").onclick=close;
  modal.addEventListener("click",e=>{if(e.target===modal)close();});
  const placementConfig=currentTournament?.placement_points_config||{"1":12,"2":9,"3":8,"4":7,"5":6,"6":5,"7":4,"8":3,"9":2,"10":1};
  modal.querySelectorAll("tbody tr").forEach(row=>row.querySelector(".ng-bulk-placement")?.addEventListener("input",()=>{
    const place=Number(row.querySelector(".ng-bulk-placement").value);
    if(Number.isInteger(place)&&place>=1)row.querySelector(".ng-bulk-points").value=String(Number(placementConfig[String(place)]||0));
  }));
  const fixtureSelect=modal.querySelector('[name="fixtureId"]');
  fixtureSelect.addEventListener("change",()=>{
    const opt=fixtureSelect.selectedOptions[0];
    if(opt?.dataset.match){modal.querySelector('[name="matchNo"]').value=opt.dataset.match;modal.querySelector('[name="map"]').value=opt.dataset.map;modal.querySelector('[name="stageName"]').value=opt.dataset.stage||"Main Stage";}
  });
  modal.querySelector("#ngRunScreenshotOcr").addEventListener("click", async () => {
    const file = modal.querySelector("#ngResultScreenshot").files?.[0];
    const status = modal.querySelector("#ngOcrStatus");
    const output = modal.querySelector("#ngOcrText");
    const button = modal.querySelector("#ngRunScreenshotOcr");
    if (!file) { msg(status, "Choose a result screenshot first.", true); return; }
    if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 8*1024*1024) {
      msg(status, "Use a PNG, JPG or WebP image under 8 MB.", true); return;
    }
    button.disabled = true; button.textContent = "Reading screenshot…";
    try {
      if (!window.Tesseract) {
        await new Promise((resolve,reject) => {
          const script=document.createElement("script");
          script.src="https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
          script.onload=()=>window.Tesseract?resolve():reject(new Error("OCR engine did not initialize."));
          script.onerror=()=>reject(new Error("Could not load the OCR engine. Check your connection and retry."));
          document.head.appendChild(script);
        });
      }
      const result=await window.Tesseract.recognize(file,"eng");
      const text=String(result?.data?.text||"");
      output.textContent=text||"No readable text detected.";
      const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      let matched=0, skipped=0;
      const rowEls=[...modal.querySelectorAll("tbody tr")];
      for(const row of rowEls){
        const team=teams.find(t=>t.id===row.dataset.teamId);
        const name=String(team?.team_name||"").trim();
        if(!name)continue;
        const line=lines.find(x=>x.toLocaleLowerCase().includes(name.toLocaleLowerCase()));
        if(!line){skipped++;continue;}
        const tail=line.slice(line.toLocaleLowerCase().indexOf(name.toLocaleLowerCase())+name.length);
        const nums=(tail.match(/\b\d{1,2}\b/g)||[]).map(Number);
        if(nums.length<2){skipped++;continue;}
        const placement=row.querySelector(".ng-bulk-placement");
        const kills=row.querySelector(".ng-bulk-kills");
        if(nums[0]>=1&&nums[0]<=20)placement.value=String(nums[0]);
        if(nums[1]>=0&&nums[1]<=99)kills.value=String(nums[1]);
        matched++;
      }
      msg(status, matched+" team row(s) prefilled from screenshot. "+skipped+" row(s) need manual entry. Verify placement and kills; enter placement points and player kills yourself.");
    } catch(error) {
      msg(status,error.message||"Screenshot OCR failed.",true);
    } finally {
      button.disabled=false; button.textContent="Read screenshot";
    }
  });
  modal.querySelector("#ngBulkResultForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const button=modal.querySelector('button[type="submit"]');
    const status=modal.querySelector("#ngBulkResultMsg");
    button.disabled=true;
    try {
      const fd=new FormData(e.currentTarget);
      const matchNo=Number(fd.get("matchNo")), mapName=String(fd.get("map")||""), stageName=String(fd.get("stageName")||"Main Stage");
      if(!Number.isInteger(matchNo)||matchNo<1)throw new Error("Enter a valid match number.");
      const fixtureId=String(fd.get("fixtureId")||"");
      if(fixtureId){const fixture=scheduleCache.find(x=>x.id===fixtureId&&x.status==="published");if(!fixture||fixture.match_no!==matchNo||fixture.map_name!==mapName||(fixture.stage_name||"Main Stage")!==stageName)throw new Error("Fixture, match number and map do not match.");}
      const rows=[...modal.querySelectorAll("tbody tr")];
      const payloads=rows.map(row=>{
        const team=teams.find(t=>t.id===row.dataset.teamId);
        const placement=Number(row.querySelector(".ng-bulk-placement").value);
        const teamKills=Number(row.querySelector(".ng-bulk-kills").value);
        const placementPoints=Number(row.querySelector(".ng-bulk-points").value);
        const player_kills=[...row.querySelectorAll(".ng-bulk-player input")].map(input=>({player_name:input.dataset.playerName,player_uid:input.dataset.playerUid,kills:Number(input.value||0)}));
        if(!Number.isInteger(placement)||placement<1||placement>20)throw new Error("Enter a valid placement for "+team.team_name+".");
        if(!Number.isInteger(teamKills)||teamKills<0||!Number.isInteger(placementPoints)||placementPoints<0)throw new Error("Kills and placement points must be non-negative whole numbers.");
        if(player_kills.some(p=>!Number.isInteger(p.kills)||p.kills<0))throw new Error("Player kills must be non-negative whole numbers.");
        const sum=player_kills.reduce((n,p)=>n+p.kills,0);
        if(sum!==teamKills)throw new Error(team.team_name+": player kills total ("+sum+") must equal team kills ("+teamKills+"). Add the player roster before entering team kills.");
        return {tournament_id:selectedTournamentId,match_no:matchNo,map_name:mapName,stage_name:stageName,fixture_id:fixtureId||null,team_id:team.id,placement,team_kills:teamKills,placement_points:placementPoints,player_kills,is_published:false};
      });
      const placements=payloads.map(p=>p.placement);
      if(new Set(placements).size!==placements.length)throw new Error("Each team must have a unique placement.");
      const existing=await db.from("match_results").select("team_id,placement").eq("tournament_id",selectedTournamentId).eq("match_no",matchNo).eq("map_name",mapName).eq("stage_name",stageName);
      if(existing.error)throw existing.error;
      if((existing.data||[]).length)throw new Error("Results already exist for this match and map. Use the existing result editor instead of bulk creating duplicates.");
      const {error}=await db.from("match_results").insert(payloads);
      if(error)throw error;
      if(fixtureId){const {error:fixtureError}=await db.from("tournament_match_schedule").update({status:"completed"}).eq("id",fixtureId);if(fixtureError)console.error("Results saved but fixture status update failed:",fixtureError.message);}
      msg(status,"Saved "+payloads.length+" team results as drafts. Review and publish them from Publish Control.");
      await loadAdmin();
      await loadPublic();
      setTimeout(close,900);
    } catch(error) {
      msg(status,error.message||"Could not save bulk results.",true);
    } finally {button.disabled=false;}
  });
};

/* SETTINGS */

$("#settingsForm").addEventListener("submit", async e => {
  e.preventDefault();

  if (!ready()) return;

  if (!selectedTournamentId) {
    msg($("#settingsMsg"), "Select a tournament first.", true);
    return;
  }

  const fd = new FormData(e.currentTarget);
  const fee = Number(fd.get("entryFee"));

  if (!Number.isFinite(fee) || fee < 0) {
    msg($("#settingsMsg"), "Enter a valid entry fee.", true);
    return;
  }

  const payload = {
    entry_fee: fee,
    bkash_number: String(fd.get("bkashNumber") || "").trim(),
    payment_instructions:
      String(fd.get("instructions") || "").trim()
  };

  const { error } = await db
    .from("tournaments")
    .update(payload)
    .eq("id", selectedTournamentId);

  if (error) {
    msg($("#settingsMsg"), error.message, true);
    return;
  }

  msg($("#settingsMsg"), "Tournament settings saved.");

  await loadAdmin();

  if (activeTournament?.id === selectedTournamentId) {
    await loadActiveTournament();
    await loadSettings();
    await loadPublic();
  }
});


/* LIVE MATCH CENTER — STREAM LINKS ONLY */
let liveSessionsCache=[];
let liveRealtimeChannel=null;
let liveRealtimeTournamentId=null;
function safeHttpUrl(value){try{const u=new URL(String(value||""));return ["http:","https:"].includes(u.protocol)?u.href:"";}catch{return "";}}
function youtubeEmbedUrl(value){
 const raw=safeHttpUrl(value);if(!raw)return "";
 try{const u=new URL(raw);let id="";
 if(u.hostname.includes("youtu.be"))id=u.pathname.split("/").filter(Boolean)[0]||"";
 if(u.hostname.includes("youtube.com"))id=u.searchParams.get("v")||((u.pathname.match(/\/(?:live|embed|shorts)\/([^/?]+)/)||[])[1]||"");
 return /^[A-Za-z0-9_-]{6,20}$/.test(id)?"https://www.youtube-nocookie.com/embed/"+id:"";
 }catch{return "";}
}
function renderLiveCenter(){
 const host=$("#liveMatchPublic");if(!host)return;
 const sessions=liveSessionsCache.filter(s=>s.is_public);
 if(!sessions.length){
  host.innerHTML='<div class="card live-empty"><b>'+(activeTournament?.is_live?'Tournament is live':'No live match details yet')+'</b><p class="muted">'+(activeTournament?.is_live?'Match and map updates will appear here as the admin adds them.':'When the tournament or a match goes live, updates will appear here.')+'</p></div>';
  return;
 }
 const seenStreams=new Set();
 host.innerHTML=sessions.map(s=>{
  const stream=safeHttpUrl(s.stream_url),embed=youtubeEmbedUrl(stream),highlight=safeHttpUrl(s.highlight_url);
  const showEmbed=embed&&!seenStreams.has(stream);
  if(showEmbed)seenStreams.add(stream);
  return '<div class="live-match-card"><div class="live-match-heading"><div><span class="live-status '+(s.live_status==="live"?"is-live":"")+'">'+(s.live_status==="live"?"● LIVE NOW":s.live_status==="completed"?"ENDED":"UPCOMING")+'</span><h3>Match '+Number(s.match_no)+' · '+esc(s.map_name)+'</h3></div></div>'+
   (showEmbed?'<div class="live-video"><iframe src="'+esc(embed)+'" title="NEXT GEN live match '+Number(s.match_no)+' '+esc(s.map_name)+'" allow="accelerometer; autoplay; encrypted-media; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>':'')+
   '<div class="live-link-row">'+(stream?'<a class="btn" href="'+esc(stream)+'" target="_blank" rel="noopener noreferrer">Watch Live ↗</a>':'<span class="muted small">Live link not added yet.</span>')+(highlight?'<a class="btn btn-outline" href="'+esc(highlight)+'" target="_blank" rel="noopener noreferrer">Watch Highlights ↗</a>':'')+'</div></div>';
 }).join("");
}
async function loadLiveCenter(tournamentId){
 if(!db||!tournamentId){liveSessionsCache=[];renderLiveCenter();renderTournamentLiveBanner();return;}
 const r=await db.from("match_live_sessions").select("*").eq("tournament_id",tournamentId).eq("is_public",true).order("match_no",{ascending:true}).order("map_name",{ascending:true}).limit(80);
 if(r.error){console.error("Live sessions:",r.error.message);return;}
 liveSessionsCache=r.data||[];renderLiveCenter();renderTournamentLiveBanner();subscribeLiveRealtime(tournamentId);
}
function subscribeLiveRealtime(tournamentId){
 if(!db||!db.channel||liveRealtimeTournamentId===tournamentId)return;
 if(liveRealtimeChannel)db.removeChannel(liveRealtimeChannel);
 liveRealtimeTournamentId=tournamentId;
 liveRealtimeChannel=db.channel("ng-live-"+tournamentId)
 .on("postgres_changes",{event:"*",schema:"public",table:"match_live_sessions",filter:"tournament_id=eq."+tournamentId},()=>loadLiveCenter(tournamentId))
 .on("postgres_changes",{event:"*",schema:"public",table:"tournaments",filter:"id=eq."+tournamentId},async()=>{await loadActiveTournament();renderTournamentLiveBanner();})
 .subscribe();
}
async function loadLiveAdmin(){
 const host=$("#liveAdminSessions");if(!host)return;
 if(!selectedTournamentId){host.innerHTML='<p class="muted">Select a tournament first.</p>';return;}
 const selected=tournamentsCache.find(t=>t.id===selectedTournamentId);
 host.innerHTML='<div class="live-admin-selected"><span class="live-admin-selected-label">CURRENTLY SELECTED</span><b>'+esc(selected?.tournament_name||"Tournament")+'</b><small>'+(selected?.is_active?"ACTIVE":"INACTIVE")+' · ID '+esc(selectedTournamentId.slice(0,8).toUpperCase())+'</small></div><p class="muted">Loading saved sessions…</p>';
 const r=await db.from("match_live_sessions").select("*").eq("tournament_id",selectedTournamentId).order("match_no",{ascending:true}).order("map_name",{ascending:true});
 if(r.error){host.innerHTML='<p class="form-msg error-text">Could not load sessions: '+esc(r.error.message)+'</p>';return;}
 liveSessionsCache=r.data||[];
 host.innerHTML='<div class="live-admin-selected"><span class="live-admin-selected-label">CURRENTLY SELECTED</span><b>'+esc(selected?.tournament_name||"Tournament")+'</b><small>'+(selected?.is_active?"ACTIVE":"INACTIVE")+' · ID '+esc(selectedTournamentId.slice(0,8).toUpperCase())+'</small></div>'+ (liveSessionsCache.map(s=>'<div class="admin-row"><div><b>Match '+Number(s.match_no)+' · '+esc(s.map_name)+'</b><small><span class="live-admin-status '+esc(s.live_status)+'">'+esc(s.live_status==="completed"?"ENDED":s.live_status.toUpperCase())+'</span> · '+(s.is_public?"Public":(!s.stream_url?"No live planned":"Hidden"))+' · '+(s.stream_url?"Stream added":"No stream link")+'</small></div><div class="admin-actions"><button class="btn btn-outline mini" type="button" onclick="editLiveSession(\''+s.id+'\')">Edit</button><button class="btn btn-outline mini danger" type="button" onclick="clearLiveSession(\''+s.id+'\')">Clear</button></div></div>').join("")||'<p class="muted">No live sessions created for this tournament yet.</p>');
}
async function loadTournamentLiveAdmin(){
 const host=$("#tournamentLiveAdminStatus");if(!host)return;
 const t=tournamentsCache.find(x=>x.id===selectedTournamentId);
 host.innerHTML=t?'<div class="admin-row"><div style="width:100%"><b>'+esc(t.tournament_name)+'</b><small>'+(t.is_live?'● Tournament LIVE':'Tournament not live')+' · '+(t.live_stream_url?'Broadcast link saved':'No tournament-wide link')+'</small><input id="liveTournamentBroadcastUrl" type="url" value="'+esc(t.live_stream_url||'')+'" placeholder="Tournament-wide YouTube / Facebook link (optional)" style="width:100%;max-width:520px;margin:10px 0;padding:10px;background:#0e1420;color:#fff;border:1px solid #344057;border-radius:5px">'+(t.is_live?'<button class="btn btn-outline mini danger" type="button" onclick="endTournamentLive(\''+t.id+'\')">End Tournament Live</button>':'<button class="btn mini" type="button" onclick="startTournamentLive(\''+t.id+'\')">Start Tournament Live</button>')+'</div></div>':'<p class="muted">Select a tournament in the Tournaments tab first.</p>';
}
window.editLiveSession=async id=>{
 const r=await db.from("match_live_sessions").select("*").eq("id",id).single();if(r.error){alert(r.error.message);return;}
 const f=$("#liveSessionForm"),d=r.data;if(!f)return;
 f.elements.matchNo.value=d.match_no;
 f.querySelectorAll('input[name="mapNames"]').forEach(x=>x.checked=x.value===d.map_name);
 f.elements.liveStatus.value=d.live_status;
 f.elements.streamUrl.value=d.stream_url||"";f.elements.highlightUrl.value=d.highlight_url||"";f.elements.isPublic.checked=d.is_public;
 f.dataset.editId=id;$("#liveSessionSaveBtn").textContent="Update This Map";
};
window.clearLiveSession=async id=>{if(!ready())return;const session=liveSessionsCache.find(x=>x.id===id);if(!session)return;if(!await askConfirmation('Clear Match '+session.match_no+' - '+session.map_name+' live session? This removes only this live session, not tournament or match results.'))return;const result=await db.from('match_live_sessions').delete().eq('id',id).select('id');if(result.error){alert('Could not clear live session: '+result.error.message);return;}if(!result.data||!result.data.length){alert('Nothing was deleted. Check admin permission for this session.');return;}if($('#liveSessionForm')?.dataset.editId===id)resetLiveSessionForm();await loadLiveAdmin();alert('Live session cleared.');};
window.resetLiveSessionForm=()=>{const f=$("#liveSessionForm");if(!f)return;f.reset();delete f.dataset.editId;$("#liveSessionSaveBtn").textContent="Create Live Sessions";};
$("#liveSessionForm")?.addEventListener("submit",async e=>{
 e.preventDefault();if(!ready())return;
 const f=e.currentTarget,fd=new FormData(f),targetTournamentId=selectedTournamentId,n=Number(fd.get("matchNo")),maps=fd.getAll("mapNames").map(x=>String(x).trim()).filter(Boolean);
 if(!targetTournamentId){msg($("#liveSessionMsg"),"Select a tournament in the Tournaments tab first.",true);return;}
 const selected=tournamentsCache.find(t=>t.id===targetTournamentId);
 if(!selected){msg($("#liveSessionMsg"),"Selected tournament could not be verified. Re-select it and try again.",true);return;}
 const stream=safeHttpUrl(fd.get("streamUrl")),highlight=safeHttpUrl(fd.get("highlightUrl"));
 if(!Number.isInteger(n)||n<1||!maps.length){msg($("#liveSessionMsg"),"Enter a valid match number and select at least one map.",true);return;}
 if(f.dataset.editId&&maps.length!==1){msg($("#liveSessionMsg"),"When editing, select exactly one map.",true);return;}
 if((fd.get("streamUrl")&&!stream)||(fd.get("highlightUrl")&&!highlight)){msg($("#liveSessionMsg"),"Use a valid http/https URL.",true);return;}
 const user=(await db.auth.getUser()).data.user,status=String(fd.get("liveStatus")||"upcoming"),now=new Date().toISOString();
 const liveEnabled=fd.get("liveEnabled")!=="no";const common={tournament_id:targetTournamentId,match_no:n,live_status:status,stream_url:liveEnabled?(stream||null):null,highlight_url:liveEnabled?(highlight||null):null,is_public:liveEnabled&&fd.get("isPublic")==="on",updated_by:user?.id||null,updated_at:now,started_at:status==="live"?now:null,completed_at:status==="completed"?now:null};
 $("#liveSessionSaveBtn").disabled=true;$("#liveSessionSaveBtn").textContent="Saving…";
 try{
  let r;
  if(f.dataset.editId)r=await db.from("match_live_sessions").update({...common,map_name:maps[0]}).eq("id",f.dataset.editId).select("id,tournament_id,match_no,map_name,live_status,is_public");
  else r=await db.from("match_live_sessions").upsert(maps.map(map_name=>({...common,map_name,created_by:user?.id||null})),{onConflict:"tournament_id,match_no,map_name"}).select("id,tournament_id,match_no,map_name,live_status,is_public");
  if(r.error)throw r.error;
  if(!r.data||r.data.length!==maps.length)throw new Error("Save response did not confirm all selected map sessions. Refresh the list and check the tournament selection.");
  const verify=await db.from("match_live_sessions").select("id,match_no,map_name,live_status,is_public").eq("tournament_id",targetTournamentId).eq("match_no",n).in("map_name",maps);
  if(verify.error)throw verify.error;
  const saved=(verify.data||[]).filter(row=>row.live_status===status&&row.is_public===(liveEnabled&&fd.get("isPublic")==="on"));
  if(saved.length!==maps.length)throw new Error("Database save verification mismatch. Saved "+saved.length+" of "+maps.length+" map sessions.");
  msg($("#liveSessionMsg"),saved.length+" map session(s) saved as "+(status==="completed"?"ENDED":status.toUpperCase())+" under "+selected.tournament_name+(liveEnabled?".":" (No live coverage planned; session stays hidden from public view)."));
  resetLiveSessionForm();
  await loadLiveAdmin();
  if(activeTournament?.id===targetTournamentId)await loadLiveCenter(targetTournamentId);
 }catch(error){msg($("#liveSessionMsg"),"Save failed: "+(error?.message||String(error)),true);}
 finally{$("#liveSessionSaveBtn").disabled=false;$("#liveSessionSaveBtn").textContent=f.dataset.editId?"Update This Map":"Create Live Sessions";}
});
/* END LIVE MATCH CENTER */




/* TOURNAMENT INSIGHTS — standings, Booyah and player performance */
window.loadTournamentInsights = async () => {
  const host = $("#ngTournamentInsights");
  if (!host) return;
  if (!selectedTournamentId) {
    host.innerHTML = '<div class="card"><b>No tournament selected</b><p class="muted">Create or select a tournament in Event Manager first.</p></div>';
    return;
  }
  host.innerHTML = '<div class="ng-insights-loading">Loading tournament statistics…</div>';
  try {
    const [teamRes, resultRes, tournamentRes] = await Promise.all([
      db.from("teams").select("id,team_name,status,players,logo_url").eq("tournament_id", selectedTournamentId),
      db.from("match_results").select("match_no,map_name,stage_name,team_id,placement,team_kills,placement_points,player_kills,is_published").eq("tournament_id", selectedTournamentId),
      db.from("tournaments").select("tournament_name,format_type,target_points,kill_point_value,placement_points_config,stage_config").eq("id", selectedTournamentId).maybeSingle()
    ]);
    const error = teamRes.error || resultRes.error || tournamentRes.error;
    if (error) throw error;
    const teams = teamRes.data || [];
    const results = resultRes.data || [];
    const teamStats = teams.map(team => {
      const rows = results.filter(row => row.team_id === team.id);
      return { team, ...aggregate(rows, Number(tournamentRes.data?.kill_point_value ?? 1)), published: rows.filter(row => row.is_published).length, drafts: rows.filter(row => !row.is_published).length };
    }).sort((a,b) => b.booyah-a.booyah || b.kills-a.kills || b.placementPoints-a.placementPoints || b.points-a.points || a.team.team_name.localeCompare(b.team.team_name));
    const booyah = [...teamStats].sort((a,b) => b.booyah-a.booyah || b.points-a.points || b.kills-a.kills);
    const matchKeys = new Set(results.map(row => String(row.stage_name||"Main Stage") + "::" + String(row.match_no) + "::" + String(row.map_name)));
    const totalKills = results.reduce((sum,row) => sum + Number(row.team_kills || 0), 0);
    const totalBooyahs = results.filter(row => Number(row.placement) === 1).length;
    const players = [];
    results.forEach(result => (Array.isArray(result.player_kills) ? result.player_kills : []).forEach(p => {
      const identity = { uid: p.player_uid || p.uid || "", name: p.player_name || p.name || "" };
      if (!identity.uid && !identity.name) return;
      let stat = players.find(item => samePlayer(item.identity, identity));
      if (!stat) {
        stat = { identity, name: identity.name || ("UID " + identity.uid), uid: identity.uid, teamName: teams.find(t => t.id === result.team_id)?.team_name || "Team", kills: 0, matches: 0 };
        players.push(stat);
      }
      stat.kills += Number(p.kills || 0);
      stat.matches += 1;
    }));
    players.sort((a,b) => b.kills-a.kills || (b.kills/Math.max(1,b.matches))-(a.kills/Math.max(1,a.matches)) || a.name.localeCompare(b.name));
    const mapStats = [...new Set(results.map(row => row.map_name))].map(mapName => {
      const rows = results.filter(row => row.map_name === mapName);
      return { mapName, matches: new Set(rows.map(row => row.match_no)).size, kills: rows.reduce((n,row) => n+Number(row.team_kills||0),0), booyah: rows.filter(row => Number(row.placement)===1).length, points: rows.reduce((n,row)=>n+Number(row.team_kills||0)*Number(tournamentRes.data?.kill_point_value??1)+Number(row.placement_points||0),0) };
    }).sort((a,b) => b.points-a.points);
    const tournament=tournamentRes.data||{};
    let championRushHtml="";
    if(tournament.format_type==="champion_rush"&&Number(tournament.target_points)>0){
      const target=Number(tournament.target_points),killValue=Number(tournament.kill_point_value??1);
      const totals=new Map(),qualifiedAt=new Map();let winner=null;
      const groups=[...new Map(results.filter(r=>r.is_published).map(r=>[String(r.stage_name||"Main Stage")+"::"+String(r.match_no)+"::"+r.map_name,{stageName:r.stage_name||"Main Stage",matchNo:Number(r.match_no),mapName:r.map_name}])).values()].sort((a,b)=>a.stageName.localeCompare(b.stageName)||a.matchNo-b.matchNo||a.mapName.localeCompare(b.mapName));
      for(const group of groups){
        const rows=results.filter(r=>r.is_published&&(r.stage_name||"Main Stage")===group.stageName&&Number(r.match_no)===group.matchNo&&r.map_name===group.mapName);
        const alreadyQualified=new Set(qualifiedAt.keys());
        rows.forEach(r=>totals.set(r.team_id,(totals.get(r.team_id)||0)+Number(r.placement_points||0)+Number(r.team_kills||0)*killValue));
        const booyahRow=rows.find(r=>Number(r.placement)===1&&alreadyQualified.has(r.team_id));
        if(booyahRow){winner={teamId:booyahRow.team_id,stageName:group.stageName,matchNo:group.matchNo,mapName:group.mapName};break;}
        rows.forEach(r=>{const total=totals.get(r.team_id)||0;if(total>=target&&!qualifiedAt.has(r.team_id))qualifiedAt.set(r.team_id,{stageName:group.stageName,matchNo:group.matchNo,mapName:group.mapName});});
      }
      const qualified=[...qualifiedAt.keys()].map(id=>({name:teams.find(t=>t.id===id)?.team_name||"Team",...qualifiedAt.get(id)}));
      championRushHtml='<section class="card" style="margin:16px 0;border-color:#3c83b9"><h4>Champion Rush · Target '+target+' points</h4>'+
        (winner?'<p><b>Champion detected: '+esc(teams.find(t=>t.id===winner.teamId)?.team_name||"Team")+'</b> · Booyah in Match '+winner.matchNo+' ('+esc(winner.mapName)+')</p>':
        '<p class="muted">'+(qualified.length?qualified.map(x=>esc(x.name)+" qualified after "+esc(x.stageName)+" · Match "+x.matchNo).join(" · "):"No team has reached the target yet.")+'</p><p class="small muted">Winner is detected when a previously qualified team earns a Booyah in a later match. Publish results to update this status.</p>')+'</section>';
    }
    const stageDefs=(Array.isArray(tournament.stage_config)?tournament.stage_config:[]).map((item,index)=>typeof item==="string"?{stage_no:index+1,name:item,advance_count:6}:item).filter(item=>item?.name);
    const qualifyingDefs=stageDefs.slice(0,-1);
    const qualificationHtml=["qualifiers","multi_stage"].includes(tournament.format_type)&&qualifyingDefs.length
      ? '<section class="card" style="margin:16px 0"><h4>Qualification & Advancement</h4><p class="muted small">Published results only · ranking: Booyah, kills, placement points, then total points.</p>'+
        qualifyingDefs.map(stage=>{
          const cut=Number(stage.advance_count||stageDefs[0]?.advance_count||6);
          const ranked=teams.filter(t=>t.status==="approved").map(team=>({team,...aggregate(results.filter(r=>r.is_published&&(r.stage_name||"Main Stage")===stage.name&&r.team_id===team.id),Number(tournament.kill_point_value??1))})).sort((x,y)=>y.booyah-x.booyah||y.kills-x.kills||y.placementPoints-x.placementPoints||y.points-x.points||x.team.team_name.localeCompare(y.team.team_name));
          return '<div class="table-wrap" style="margin:12px 0"><b>'+esc(stage.name)+' · Top '+cut+' advance</b><table><thead><tr><th>#</th><th>Team</th><th>Booyah</th><th>Kills</th><th>Points</th><th>Status</th></tr></thead><tbody>'+
            (ranked.length?ranked.map((row,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(row.team.team_name)+'</td><td>'+row.booyah+'</td><td>'+row.kills+'</td><td>'+row.points+'</td><td><b>'+(row.matches===0?'Awaiting results':i<cut?'ADVANCES':'ELIMINATED')+'</b></td></tr>').join(""):'<tr><td colspan="6" class="empty">No approved teams or published results for this stage yet.</td></tr>')+
          '</tbody></table></div>';
        }).join("")+'</section>'
      : "";
    const tournamentName = tournamentRes.data?.tournament_name || "Selected tournament";
    const teamRows = teamStats.slice(0,12).map((s,i) => '<tr><td>'+(i+1)+'</td><td>'+esc(s.team.team_name)+'</td><td>'+s.matches+'</td><td>'+s.booyah+'</td><td>'+s.kills+'</td><td><b>'+s.points+'</b></td></tr>').join("");
    const booyahRows = booyah.filter(s=>s.booyah>0).slice(0,10).map((s,i) => '<tr><td>'+(i+1)+'</td><td>'+esc(s.team.team_name)+'</td><td><b>'+s.booyah+'</b></td><td>'+s.kills+'</td><td>'+s.points+'</td></tr>').join("");
    const playerRows = players.slice(0,10).map((p,i) => '<tr><td>'+(i+1)+'</td><td>'+esc(p.name)+'</td><td>'+esc(p.teamName)+'</td><td>'+p.matches+'</td><td><b>'+p.kills+'</b></td></tr>').join("");
    const mapRows = mapStats.map((m,i) => '<tr><td>'+(i+1)+'</td><td>'+esc(m.mapName)+'</td><td>'+m.matches+'</td><td>'+m.kills+'</td><td>'+m.booyah+'</td><td>'+m.points+'</td></tr>').join("");
    host.innerHTML =
      '<div class="ng-insights-title"><b>'+esc(tournamentName)+'</b><span>'+matchKeys.size+' match/map sets recorded</span></div>'+
      championRushHtml+
      qualificationHtml+
      '<div class="ng-insights-kpis"><div><small>REGISTERED TEAMS</small><b>'+teams.length+'</b></div><div><small>APPROVED TEAMS</small><b>'+teams.filter(t=>t.status==="approved").length+'</b></div><div><small>RESULT ROWS</small><b>'+results.length+'</b></div><div><small>PUBLISHED / DRAFT</small><b>'+results.filter(r=>r.is_published).length+' / '+results.filter(r=>!r.is_published).length+'</b></div><div><small>TOTAL TEAM KILLS</small><b>'+totalKills+'</b></div><div><small>BOOYAHS</small><b>'+totalBooyahs+'</b></div></div>'+
      '<div class="ng-insights-grid">'+
        '<section class="card"><h4>Overall standings</h4><div class="table-wrap"><table><thead><tr><th>#</th><th>Team</th><th>Matches</th><th>Booyah</th><th>Kills</th><th>Points</th></tr></thead><tbody>'+(teamRows||'<tr><td colspan="6" class="empty">No teams yet.</td></tr>')+'</tbody></table></div></section>'+
        '<section class="card"><h4>Booyah board</h4><p class="muted small">Teams ranked by first-place finishes.</p><div class="table-wrap"><table><thead><tr><th>#</th><th>Team</th><th>Wins</th><th>Kills</th><th>Points</th></tr></thead><tbody>'+(booyahRows||'<tr><td colspan="5" class="empty">No Booyah recorded yet.</td></tr>')+'</tbody></table></div></section>'+
        '<section class="card"><h4>Top fraggers</h4><div class="table-wrap"><table><thead><tr><th>#</th><th>Player</th><th>Team</th><th>Matches</th><th>Kills</th></tr></thead><tbody>'+(playerRows||'<tr><td colspan="5" class="empty">No player kill data yet.</td></tr>')+'</tbody></table></div></section>'+
        '<section class="card"><h4>Map performance</h4><div class="table-wrap"><table><thead><tr><th>#</th><th>Map</th><th>Matches</th><th>Kills</th><th>Booyah</th><th>Points</th></tr></thead><tbody>'+(mapRows||'<tr><td colspan="6" class="empty">No map results yet.</td></tr>')+'</tbody></table></div></section>'+
      '</div>';
  } catch (error) {
    host.innerHTML = '<div class="card"><b>Statistics could not load</b><p class="form-msg">'+esc(error.message || String(error))+'</p><button class="btn btn-outline" type="button" onclick="loadTournamentInsights()">Retry</button></div>';
  }
};

/* FREE POSTER STUDIO — dynamic tournament assets from published data */
window.loadTournamentPosterStudio = async () => {
  const host = $("#ngPosterStudioContent");
  if (!host) return;
  if (!selectedTournamentId) {
    host.innerHTML = '<div class="card"><b>No tournament selected</b><p class="muted">Select a tournament in Event Manager first.</p></div>';
    return;
  }
  host.innerHTML = '<div class="ng-insights-loading">Preparing poster templates…</div>';
  try {
    const [tournamentRes, teamRes, resultRes, scheduleRes] = await Promise.all([
      db.from("tournaments").select("*").eq("id", selectedTournamentId).single(),
      db.from("teams").select("id,team_name,logo_url,players,status").eq("tournament_id", selectedTournamentId).eq("status","approved"),
      db.from("match_results").select("match_no,map_name,stage_name,team_id,placement,team_kills,placement_points,player_kills,is_published").eq("tournament_id", selectedTournamentId).eq("is_published",true),
      db.from("tournament_match_schedule").select("match_no,map_name,stage_name,scheduled_at,status").eq("tournament_id", selectedTournamentId).neq("status","cancelled").order("scheduled_at")
    ]);
    const error = tournamentRes.error || teamRes.error || resultRes.error || scheduleRes.error;
    if (error) throw error;
    const tournament = tournamentRes.data;
    const teams = teamRes.data || [];
    const results = resultRes.data || [];
    const schedules = scheduleRes.data || [];
    const matchGroups = [...new Map(results.map(row => [String(row.stage_name||"Main Stage")+"::"+String(row.match_no)+"::"+row.map_name,{stageName:row.stage_name||"Main Stage",matchNo:Number(row.match_no),mapName:row.map_name}])).values()].sort((a,b)=>a.stageName.localeCompare(b.stageName)||a.matchNo-b.matchNo || a.mapName.localeCompare(b.mapName));
    const teamStats = teams.map(team => ({team,...aggregate(results.filter(row=>row.team_id===team.id),Number(tournament.kill_point_value??1))})).sort((a,b)=>b.booyah-a.booyah || b.kills-a.kills || b.placementPoints-a.placementPoints || b.points-a.points);
    const booyahStats = [...teamStats].sort((a,b)=>b.booyah-a.booyah || b.kills-a.kills || b.placementPoints-a.placementPoints || b.points-a.points);
    const playerStats = [];
    results.forEach(result => (Array.isArray(result.player_kills)?result.player_kills:[]).forEach(p=>{
      const identity={uid:p.player_uid||p.uid||"",name:p.player_name||p.name||""};
      if(!identity.uid&&!identity.name)return;
      let item=playerStats.find(x=>samePlayer(x.identity,identity));
      if(!item){item={identity,name:identity.name||("UID "+identity.uid),teamName:teams.find(t=>t.id===result.team_id)?.team_name||"Team",kills:0,matches:0};playerStats.push(item);}
      item.kills+=Number(p.kills||0);item.matches++;
    }));
    playerStats.sort((a,b)=>b.kills-a.kills || a.name.localeCompare(b.name));
    const matchOptions = matchGroups.map(g=>'<option value="'+esc(g.stageName+'::'+g.matchNo+'::'+g.mapName)+'">'+esc(g.stageName)+' · Match '+g.matchNo+' · '+esc(g.mapName)+'</option>').join("");
    host.innerHTML =
      '<div class="ng-poster-controls"><label>Poster format<select id="ngPosterType"><option value="event">Tournament announcement</option><option value="match">Match results</option><option value="standings">Overall point table</option><option value="booyah">Booyah leaderboard</option><option value="mvp">MVP leaderboard</option><option value="teams">Approved teams</option></select></label><label id="ngPosterMatchWrap" class="hidden">Select published match<select id="ngPosterMatch">'+matchOptions+'</select></label><div class="ng-poster-actions"><button class="btn btn-outline" id="ngPosterRefresh" type="button">Refresh preview</button><button class="btn" id="ngPosterDownload" type="button">Download PNG</button></div></div><p id="ngPosterMsg" class="form-msg" aria-live="polite"></p><div class="ng-poster-preview-shell"><div id="ngPosterPreview" class="ng-poster-preview"></div></div>';
    const typeSelect=$("#ngPosterType"), matchWrap=$("#ngPosterMatchWrap"), matchSelect=$("#ngPosterMatch"), preview=$("#ngPosterPreview");
    const logoMarkup='<div class="ng-poster-brand"><img src="/ng-logo.webp" alt="NEXT GEN"><span><b>NEXT GEN</b><small>ESPORTS ORGANIZATION</small></span></div>';
    const tableMarkup=(headers,rows)=>'<table class="ng-poster-table"><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows+'</tbody></table>';
    const teamTableRows=teamStats.slice(0,10).map((s,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(s.team.team_name)+'</td><td>'+s.booyah+'</td><td>'+s.kills+'</td><td><b>'+s.points+'</b></td></tr>').join("");
    const booyahRows=booyahStats.filter(s=>s.booyah>0).slice(0,10).map((s,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(s.team.team_name)+'</td><td><b>'+s.booyah+'</b></td><td>'+s.kills+'</td></tr>').join("");
    const mvpRows=playerStats.slice(0,10).map((p,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(p.name)+'</td><td>'+esc(p.teamName)+'</td><td>'+p.kills+'</td></tr>').join("");
    const teamCards=teams.slice(0,12).map((team,i)=>'<div class="ng-poster-team-card"><span>'+(i+1).toString().padStart(2,"0")+'</span><b>'+esc(team.team_name)+'</b><small>'+(Array.isArray(team.players)?team.players.length:0)+' roster slots</small></div>').join("");
    const scheduleText=schedules.slice(0,4).map(x=>esc(x.stage_name||"Main Stage")+' · MATCH '+Number(x.match_no)+' · '+esc(x.map_name)+' · '+esc(formatScheduleDate(x.scheduled_at))).join('<br>');
    const render = () => {
      const type=typeSelect.value;
      matchWrap.classList.toggle("hidden",type!=="match");
      let heading="", subheading="", body="";
      if(type==="event"){
        heading=esc(tournament.tournament_name||"NEXT GEN TOURNAMENT");
        subheading="REGISTRATION & EVENT INFORMATION";
        body='<div class="ng-poster-event-grid"><div><small>GAME MODE</small><b>'+esc(tournament.game_mode||"Squad")+'</b></div><div><small>TEAM SLOTS</small><b>'+Number(tournament.total_slots||0)+'</b></div><div><small>ENTRY FEE</small><b>'+(Number(tournament.entry_fee||0)>0?'৳'+esc(tournament.entry_fee):'FREE')+'</b></div><div><small>PRIZE POOL</small><b>'+(tournament.prize_pool?'৳'+esc(tournament.prize_pool):'TO BE ANNOUNCED')+'</b></div></div><div class="ng-poster-callout">REGISTRATION OPEN · JOIN THE BATTLE</div>'+(scheduleText?'<div class="ng-poster-schedule"><small>UPCOMING MATCHES</small><p>'+scheduleText+'</p></div>':'');
      } else if(type==="match"){
        const selected=matchSelect.value.split("::");
        const rows=results.filter(r=>(r.stage_name||"Main Stage")===selected[0]&&Number(r.match_no)===Number(selected[1])&&r.map_name===selected[2]).sort((a,b)=>Number(a.placement)-Number(b.placement)||Number(b.team_kills)-Number(a.team_kills));
        heading='MATCH '+esc(selected[1]||'—');
        subheading=esc(selected[0]||'Main Stage')+' · '+esc(selected[2]||'MATCH RESULTS')+' · OFFICIAL RESULTS';
        body=tableMarkup(["RANK","TEAM","PLACE","KILLS","POINTS"],rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(teams.find(t=>t.id===r.team_id)?.team_name||"Team")+'</td><td>'+Number(r.placement)+'</td><td>'+Number(r.team_kills)+'</td><td><b>'+(Number(r.placement_points||0)+Number(r.team_kills||0)*Number(tournament.kill_point_value??1))+'</b></td></tr>').join("")||'<tr><td colspan="5">No published results for this match.</td></tr>');
      } else if(type==="standings"){
        heading="OVERALL POINT TABLE";subheading=esc(tournament.tournament_name||"NEXT GEN TOURNAMENT");
        body=tableMarkup(["RANK","TEAM","BOOYAH","KILLS","POINTS"],teamTableRows||'<tr><td colspan="5">No standings available yet.</td></tr>');
      } else if(type==="booyah"){
        heading="BOOYAH LEADERBOARD";subheading=esc(tournament.tournament_name||"NEXT GEN TOURNAMENT");
        body=tableMarkup(["RANK","TEAM","WINS","KILLS"],booyahRows||'<tr><td colspan="4">No Booyah recorded yet.</td></tr>');
      } else if(type==="mvp"){
        heading="MVP LEADERBOARD";subheading=esc(tournament.tournament_name||"NEXT GEN TOURNAMENT");
        body=tableMarkup(["RANK","PLAYER","TEAM","KILLS"],mvpRows||'<tr><td colspan="4">No player stats available yet.</td></tr>');
      } else {
        heading="APPROVED TEAMS";subheading=esc(tournament.tournament_name||"NEXT GEN TOURNAMENT");
        body='<div class="ng-poster-team-grid">'+(teamCards||'<p>No approved teams yet.</p>')+'</div>';
      }
      preview.innerHTML='<article id="ngPosterArt" class="ng-poster-art">'+logoMarkup+'<div class="ng-poster-eyebrow">OFFICIAL NEXT GEN EVENT</div><h2>'+heading+'</h2><p class="ng-poster-subtitle">'+subheading+'</p><div class="ng-poster-rule"></div><div class="ng-poster-body">'+body+'</div><footer><span>YOUR BATTLE. YOUR LEGACY.</span><b>NEXT GEN · OFFICIAL</b></footer></article>';
    };
    typeSelect.addEventListener("change",render);
    matchSelect.addEventListener("change",render);
    $("#ngPosterRefresh").addEventListener("click",render);
    $("#ngPosterDownload").addEventListener("click",async()=>{
      const button=$("#ngPosterDownload"),status=$("#ngPosterMsg");
      button.disabled=true;msg(status,"Rendering high-resolution poster…");
      try{
        const html2canvas=await loadHtml2Canvas();
        const art=$("#ngPosterArt");
        if(document.fonts?.ready)await document.fonts.ready;
        const canvas=await html2canvas(art,{backgroundColor:"#07172a",scale:2,useCORS:true,allowTaint:false,logging:false});
        const safeName=String(tournament.tournament_name||"NEXT-GEN").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").toUpperCase();
        const fileName="NEXT-GEN-"+typeSelect.value.toUpperCase()+"-"+safeName+".png";
        canvas.toBlob(blob=>{
          if(!blob){msg(status,"Could not create the PNG file.",true);return;}
          const url=URL.createObjectURL(blob),link=document.createElement("a");
          link.href=url;link.download=fileName;document.body.appendChild(link);link.click();link.remove();
          setTimeout(()=>URL.revokeObjectURL(url),3000);
          msg(status,"Poster downloaded: "+fileName);
        },"image/png");
      }catch(error){msg(status,"Poster export failed: "+(error.message||String(error)),true);}
      finally{button.disabled=false;}
    });
    render();
  } catch (error) {
    host.innerHTML = '<div class="card"><b>Poster Studio could not load</b><p class="form-msg">'+esc(error.message || String(error))+'</p><button class="btn btn-outline" type="button" onclick="loadTournamentPosterStudio()">Retry</button></div>';
  }
};


/* START */

async function init() {
  playerInputs();

  if (!db) return;

  // Listen for Supabase's restored browser session as well as fresh sign-ins.
  // Supabase's default browser storage is used so sessions survive page reloads.
  db.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
      if (session) {
        setTimeout(() => showAdmin().catch(error => {
          console.error("Admin session restore failed:", error);
          msg($("#loginMsg"), "Admin session found, but the panel could not load: " + (error?.message || String(error)), true);
        }), 0);
      }
    } else if (event === "PASSWORD_RECOVERY") {
      $("#adminPanel").classList.add("hidden");
      $("#adminLogin").classList.add("hidden");
      $("#forgotPasswordForm")?.classList.add("hidden");
      $("#newAdminPasswordForm")?.classList.remove("hidden");
      $("#adminModal").classList.remove("hidden");
      msg($("#newAdminPasswordMsg"), "Choose a new password for your admin account.");
    } else if (event === "SIGNED_OUT") {
      $("#adminPanel").classList.add("hidden");
      document.body.classList.remove("organizer-authenticated");
      $("#newAdminPasswordForm")?.classList.add("hidden");
      $("#adminLogin").classList.remove("hidden");
    }
  });

  await loadActiveTournament();
  await loadSettings();
  await loadPublic();
  subscribeToPublicResultChanges();

  const { data: { session }, error: sessionError } = await db.auth.getSession();
  if (sessionError) console.error("Could not restore Supabase session:", sessionError);
  if (session) await showAdmin();
}

init().catch(error => {
  console.error("NEXT GEN app initialization failed:", error);
  const message = esc(error?.message || String(error));
  const standings = $("#standingsBody");
  const mvp = $("#mvpBody");
  const teams = $("#teamCards");
  if (standings) standings.innerHTML = '<tr><td colspan="6" class="empty">App initialization failed: ' + message + '</td></tr>';
  if (mvp) mvp.innerHTML = '<tr><td colspan="6" class="empty">App initialization failed: ' + message + '</td></tr>';
  if (teams) teams.innerHTML = '<div class="card empty">App initialization failed: ' + message + '</div>';
});
