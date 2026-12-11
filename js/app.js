// Hall Food Token Management System — Firebase backend version
// Frontend: plain HTML / CSS / JavaScript (no framework).
// Backend: Firebase Authentication (email + password) + Cloud Firestore
// (project: HallBite, see js/firebase-config.js) for BOTH Student and Admin.
// Collections: users/{uid}, tokens/{tokenId}, halls/{code}, payments/{id}.
// App data lives only in Firestore (nothing is stored in the browser),
// and there is NO plaintext password anywhere in this file — passwords are
// handled only by Firebase Authentication, and session persistence is
// Firebase Auth's own.
const HALLS = ["BSMRH","JAMH","SJRH","AKBH","SJJIH"];
const DEFAULT_PRICES = { lunchPrice: 50, dinnerPrice: 60 };
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const todayStr = (d=new Date()) => d.toISOString().slice(0,10);
const taka = n => "৳" + Number(n).toLocaleString("en-IN");

// --- Firebase init ---
let auth = null, fs = null, firebaseReady = false;
try {
  if (window.firebase && window.HFT_FIREBASE_CONFIG) {
    firebase.initializeApp(window.HFT_FIREBASE_CONFIG);
    auth = firebase.auth();
    fs = firebase.firestore();
    firebaseReady = true;
  }
} catch (e) { console.error("Firebase init failed:", e); }

function firebaseErrorMessage(e){
  const code = (e && e.code) || "";
  if (code === "permission-denied" || /permission/i.test((e && e.message) || "")) {
    return "Permission denied by Firestore.\nCheck: (1) firestore.rules is published in the Firebase Console (Firestore Database → Rules → Publish), (2) you are signed in with the right account, and (3) your users/{your-uid} profile doc exists with the right role.";
  }
  if (["auth/wrong-password","auth/user-not-found","auth/invalid-credential","auth/invalid-login-credentials"].includes(code)) return "Wrong email or password.";
  if (code === "auth/email-already-in-use") return "An account with this email already exists. Try logging in instead.";
  if (code === "auth/weak-password") return "Password is too weak — use at least 6 characters.";
  if (code === "auth/invalid-email") return "That email address is not valid.";
  if (code === "auth/network-request-failed") return "Network error — check your internet connection and try again.";
  return (e && e.message) || "Something went wrong. Please try again.";
}

// --- App state (in memory only; the database is Firestore) ---
let currentUser = null;      // users/{uid} profile: {uid, name, studentId, hall, email, role}
let hallsCache = null;       // { BSMRH: {name, lunchPrice, dinnerPrice, active}, ... }
let adminTokensCache = [];   // last token list loaded by the admin dashboard (for CSV export)
let registering = false;     // true while a register flow is creating the profile doc

function me(){ return currentUser; }

async function fetchProfile(uid){
  const doc = await fs.collection("users").doc(uid).get();
  if (!doc.exists) return null;
  return Object.assign({ uid: doc.id }, doc.data());
}

// --- Halls ---
async function loadHalls(){
  const out = {};
  HALLS.forEach(h => out[h] = { name: h, lunchPrice: DEFAULT_PRICES.lunchPrice, dinnerPrice: DEFAULT_PRICES.dinnerPrice, active: true });
  try {
    const snap = await fs.collection("halls").get();
    snap.forEach(d => { if (out[d.id]) out[d.id] = Object.assign(out[d.id], d.data(), { name: d.id }); });
  } catch (e) { console.warn("Could not load halls, using default prices:", e); }
  hallsCache = out;
  return out;
}
// Seeds the 5 hall documents ONLY when the halls collection is completely
// empty, and only for an admin session (firestore.rules: halls write = admin).
async function seedHallsIfEmpty(){
  if (!me() || me().role !== "admin") return;
  try {
    const snap = await fs.collection("halls").limit(1).get();
    if (!snap.empty) return;
    const batch = fs.batch();
    HALLS.forEach(h => batch.set(fs.collection("halls").doc(h),
      { name: h, lunchPrice: DEFAULT_PRICES.lunchPrice, dinnerPrice: DEFAULT_PRICES.dinnerPrice, active: true }));
    await batch.commit();
    console.log("Seeded halls:", HALLS.join(", "));
  } catch (e) { console.warn("seedHallsIfEmpty failed:", e); }
}

// --- Views / routing ---
function show(id){
  // "Home" means the landing page only when logged out. While signed in,
  // Home goes to the user's own dashboard (admin → Admin Dashboard,
  // student → Student panel) instead of the public landing page.
  if (id === "home" && me()) id = me().role === "admin" ? "admin" : "student";
  // Students never land on Verify (staff/admin tool) — send them to their panel.
  if (id === "verify" && me() && me().role === "student") id = "student";
  $$(".view").forEach(v=>v.classList.remove("active"));
  $("#view-"+id).classList.add("active");
  $$(".nav [data-view]").forEach(b=>b.classList.toggle("ghost", b.dataset.view!==id));
  if(id==="student") renderStudent();
  if(id==="admin") renderAdmin();
  if(id==="verify") { $("#verify-result").innerHTML=""; }
  window.scrollTo({top:0});
}
function authButtons(){
  const u = me();
  $("#btn-logout").style.display = u ? "" : "none";
  $("#btn-student").style.display = u ? "none" : "";
  $("#btn-admin").style.display = u ? "none" : "";
  // Verify is a canteen-staff/admin tool: hidden while a student is logged
  // in (students see their token status in My Tokens). Visible when logged
  // out (home page) and for admins.
  const hideVerify = !!(u && u.role === "student");
  const nv = $("#btn-nav-verify"); if (nv) nv.style.display = hideVerify ? "none" : "";
  const hv = $("#btn-hero-verify"); if (hv) hv.style.display = hideVerify ? "none" : "";
  // Landing-page auth buttons are pointless while signed in — hide them.
  const hl = $("#btn-hero-student-login"); if (hl) hl.style.display = u ? "none" : "";
  const hr = $("#btn-hero-student-register"); if (hr) hr.style.display = u ? "none" : "";
  // Floating chat button: students only (admins use the Messages card).
  const fab = $("#chat-fab"); if (fab) fab.style.display = (u && u.role === "student") ? "" : "none";
  if (!u || u.role !== "student") { const pop = $("#chat-popup"); if (pop) pop.style.display = "none"; }
  $("#who").textContent = u ? `${u.name} · ${u.hall} · ${u.role}` : "";
}

// --- Auth (Firebase Authentication + users/{uid} profile) ---
let authMode = "login", authRole = "student";
function openAuth(mode, role){
  authMode = mode;
  authRole = mode === "register" ? "student" : role; // registration is ALWAYS a student account
  $("#auth-title").textContent = (mode==="login" ? "Login — " : "Register — ") + (authRole==="admin" ? "Admin" : "Student");
  $("#auth-name-wrap").style.display = mode==="register" ? "" : "none";
  $("#auth-hall-wrap").style.display = mode==="register" ? "" : "none";
  $("#auth-studentid-wrap").style.display = mode==="register" ? "" : "none";
  $("#auth-submit").textContent = mode==="login" ? "Login" : "Create account";
  $("#auth-switch").textContent = mode==="login" ? "No account? Register" : "Have an account? Login";
  $("#auth-msg").textContent = ""; show("auth");
}

$("#auth-form").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#auth-msg");
  if (!firebaseReady) { msg.textContent = "Firebase did not load — check your internet connection and reload the page."; return; }
  const email = $("#auth-email").value.trim().toLowerCase(), pass = $("#auth-pass").value;
  const submitBtn = $("#auth-submit"); submitBtn.disabled = true;
  try {
    if (authMode === "login") {
      const cred = await auth.signInWithEmailAndPassword(email, pass);
      const profile = await fetchProfile(cred.user.uid);
      if (!profile) {
        await auth.signOut();
        msg.textContent = "No profile was found for this account. Students: register first. Admins: a users/{uid} document must be created in the Firebase Console.";
        return;
      }
      // Route by the role stored in Firestore — the panel must match the role.
      if (profile.role !== authRole) {
        await auth.signOut();
        msg.textContent = profile.role === "admin"
          ? "This is an ADMIN account — please use Admin Login."
          : "This is a STUDENT account — please use Student Login.";
        return;
      }
      currentUser = profile; authButtons();
      show(profile.role === "admin" ? "admin" : "student");
    } else {
      // Register — role is forced to "student"; a client can NEVER self-assign admin.
      const name = $("#auth-name").value.trim(), studentId = $("#auth-studentid").value.trim();
      if (!name || !studentId) { msg.textContent = "Name and Student ID are required."; return; }
      registering = true;
      const cred = await auth.createUserWithEmailAndPassword(email, pass);
      const profile = { name, studentId, hall: $("#auth-hall").value, email, role: "student", createdAt: new Date().toISOString() };
      await fs.collection("users").doc(cred.user.uid).set(profile);
      registering = false;
      currentUser = Object.assign({ uid: cred.user.uid }, profile);
      authButtons(); show("student");
    }
  } catch (err) {
    registering = false;
    console.error(err);
    msg.textContent = firebaseErrorMessage(err);
  } finally { submitBtn.disabled = false; }
});
$("#auth-switch").addEventListener("click", ()=>openAuth(authMode==="login" ? "register" : "login", authRole));
$("#btn-logout").addEventListener("click", async ()=>{ try { await auth.signOut(); } catch(e){ console.error(e); } currentUser = null; authButtons(); show("home"); });

// Session: Firebase Auth is the source of truth.
if (firebaseReady) {
  auth.onAuthStateChanged(async user => {
    if (registering) return; // register flow sets currentUser itself once the doc exists
    if (!user) { currentUser = null; authButtons(); return; }
    if (currentUser && currentUser.uid === user.uid) { authButtons(); return; }
    try {
      const profile = await fetchProfile(user.uid);
      if (!profile) { await auth.signOut(); currentUser = null; authButtons(); return; }
      currentUser = profile; authButtons();
      show(profile.role === "admin" ? "admin" : "student");
    } catch (e) { console.error("Could not load profile:", e); authButtons(); }
  });
}

// --- Student: buy token ---
async function renderStudent(){
  const u = me(); if (!u) { show("home"); return; }
  startNotices();
  startChat();
  $("#stu-welcome").textContent = `Welcome, ${u.name}!`;
  $("#stu-meta").textContent = `Hall: ${u.hall} · Student ID: ${u.studentId} · ${u.email}`;
  const halls = await loadHalls();
  const h = halls[u.hall] || { lunchPrice: DEFAULT_PRICES.lunchPrice, dinnerPrice: DEFAULT_PRICES.dinnerPrice };
  $("#price-lunch").textContent = taka(h.lunchPrice); $("#price-dinner").textContent = taka(h.dinnerPrice);
  if (!$("#buy-date").value) $("#buy-date").value = todayStr();
  $("#buy-date").min = todayStr();
  renderMyTokens();
}

function tokenIdCandidate(dateStr){
  // High-entropy ID, generated WITHOUT any Firestore read:
  // - a direct .get() on a not-yet-existing doc is denied by the rules for
  //   students (the read rule needs the doc's data), and
  // - the compat SDK has no doc().create(), so uniqueness comes from the
  //   timestamp + random suffix, double-checked by an owner-scoped query.
  const stamp = dateStr.replaceAll("-", "");
  const suffix = String(Date.now()).slice(-6) + String(1000 + Math.floor(Math.random() * 9000));
  return `HFT-${stamp}-${suffix}`;   // e.g. HFT-20261109-4839205714
}

async function buyToken(meal){
  const u = me(); if (!u) return;
  if (!firebaseReady) { alert("Firebase did not load — check your connection and reload."); return; }
  try {
    const halls = await loadHalls();
    const hallDoc = halls[u.hall] || { lunchPrice: DEFAULT_PRICES.lunchPrice, dinnerPrice: DEFAULT_PRICES.dinnerPrice };
    const price = meal === "lunch" ? hallDoc.lunchPrice : hallDoc.dinnerPrice;
    const date = $("#buy-date").value || todayStr();
    const method = $("#buy-method").value;
    // One token per student / meal / date — prevents accidental double-buy.
    const dup = await fs.collection("tokens")
      .where("ownerUid", "==", u.uid).where("mealType", "==", meal).where("date", "==", date).get();
    if (!dup.empty) { alert(`You already have a ${meal} token for ${date}. Check My Tokens.`); return; }
    const paymentStatus = method === "online" ? "paid" : "pending";   // online is SIMULATED (no live gateway yet)
    const status = method === "online" ? "unused" : "pending";        // manual: admin must approve after verifying payment
    const nowIso = new Date().toISOString();
    // Pick a unique ID: generate candidates and check each with an
    // owner-scoped query (allowed by the rules; a plain doc .get() on a
    // missing doc is not). Then write with .set().
    let token = null, tokenId = null;
    for (let attempt = 0; attempt < 10 && !token; attempt++) {
      const candidate = tokenIdCandidate(date);
      const clash = await fs.collection("tokens")
        .where("ownerUid", "==", u.uid).where("tokenId", "==", candidate).get();
      if (!clash.empty) continue;   // I already own a token with this ID — retry
      token = { tokenId: candidate, ownerUid: u.uid, studentId: u.studentId, studentName: u.name, hall: u.hall,
        mealType: meal, price, date, status, paymentMethod: method, paymentStatus, createdAt: nowIso, usedAt: null };
      tokenId = candidate;
      await fs.collection("tokens").doc(tokenId).set(token);
    }
    if (!token) { alert("Could not generate a unique Token ID — please try again."); return; }
    await fs.collection("payments").add({ ownerUid: u.uid, studentId: u.studentId, tokenId, amount: price,
      method, status: paymentStatus, gatewayRef: method === "online" ? "SIMULATED-SSL-" + Date.now() : "MANUAL", createdAt: nowIso });
    if (method === "online") {
      alert(`Payment SIMULATED (no live SSLCOMMERZ gateway connected yet) — ${taka(price)} marked paid.\nWith a real gateway, this token would be issued only after the gateway confirms payment server-side.`);
    } else {
      alert(`Request saved as PENDING.\nPay ${taka(price)} at the hall office. An admin will approve it, then your token becomes UNUSED.`);
    }
    renderStudent(); showToken(token);
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}

async function renderMyTokens(){
  const u = me(); if (!u) return;
  try {
    const snap = await fs.collection("tokens").where("ownerUid", "==", u.uid).get();
    const list = []; snap.forEach(d => list.push(d.data()));
    list.sort((a,b) => timeVal(b.createdAt) - timeVal(a.createdAt));
    $("#my-tokens").innerHTML = list.length ? list.map(t=>`<tr><td><b>${t.tokenId}</b></td><td>${t.mealType}</td><td>${t.date}</td><td>${taka(t.price)}</td><td><span class="pill ${t.status}">${t.status.toUpperCase()}</span></td><td><button class="btn small light" onclick="showTokenById('${t.tokenId}')">View / QR</button></td></tr>`).join("") : `<tr><td colspan="6" class="muted">No tokens yet — buy your first lunch or dinner token above.</td></tr>`;
  } catch (e) { console.error(e); $("#my-tokens").innerHTML = `<tr><td colspan="6" class="muted">${firebaseErrorMessage(e)}</td></tr>`; }
}

async function showTokenById(id){
  try {
    const doc = await fs.collection("tokens").doc(id).get();
    if (doc.exists) showToken(doc.data()); else alert("Token not found.");
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}
function showToken(t){
  $("#token-detail").innerHTML = `<div class="token"><h3 style="margin:0">${t.mealType.toUpperCase()} TOKEN</h3>
  <p class="small muted" style="margin:6px 0">Student: <b>${t.studentName}</b> · Hall: <b>${t.hall}</b> · ID: ${t.studentId}</p>
  <p><b>Token ID: ${t.tokenId}</b><br>Price: ${taka(t.price)} · Date: ${t.date}<br>Status: <span class="pill ${t.status}">${t.status.toUpperCase()}</span> · Payment: ${t.paymentMethod} (${t.paymentStatus})${t.usedAt ? `<br>Used at: ${new Date(t.usedAt).toLocaleString()}` : ""}</p>
  <div class="qr" id="qr-box"></div><p class="small muted">Show this QR / Token ID at the canteen. One-time use only.</p></div>`;
  show("token");
  // QR encodes the token ID only — verification looks it up in Firestore, so a copied QR cannot be reused.
  try { new QRCode(document.getElementById("qr-box"), { text: t.tokenId, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M }); }
  catch (e) { console.warn("QR library unavailable:", e); }
}

// --- Verification (one-time use; canteen desk is an admin task) ---
async function verifyToken(id, markUsed){
  id = (id || "").trim().toUpperCase();
  const box = $("#verify-result");
  if (!firebaseReady) { box.innerHTML = `<div class="notice"><b>ERROR</b> — Firebase did not load. Check the connection and reload.</div>`; return; }
  // Hard block: verification is an ADMIN-ONLY tool (canteen desk). A student
  // is refused here even for their own token — no Firestore read happens.
  const u = me();
  if (!u || u.role !== "admin") {
    box.innerHTML = `<div class="notice"><b>ADMIN ONLY</b> — token verification is done by canteen staff / admins at the desk. Students cannot verify tokens${u ? " — you can see your token's status under <b>My Tokens</b>" : " — please log in as Admin first"}.</div>`;
    return;
  }
  let doc;
  try { doc = await fs.collection("tokens").doc(id).get(); }
  catch (e) {
    console.error(e);
    box.innerHTML = (e && e.code === "permission-denied")
      ? `<div class="notice"><b>ADMIN LOGIN REQUIRED</b> — verifying / redeeming tokens at the canteen desk requires an Admin login. Please log in as Admin, then check the token again.<br><span class="small muted">If an admin is already logged in and still sees this, firestore.rules may not be published yet in the Firebase Console.</span></div>`
      : `<div class="notice"><b>ERROR</b> — ${firebaseErrorMessage(e)}</div>`;
    return;
  }
  if (!doc || !doc.exists) { box.innerHTML = `<div class="notice"><b>INVALID</b> — no token found for <code>${id || "(empty)"}</code>.</div>`; return; }
  const t = doc.data();
  if (t.status === "pending") { box.innerHTML = `<div class="notice"><b>PENDING</b> — ${t.tokenId} (${t.mealType}, ${t.date}) is awaiting admin payment approval. Do not serve yet.</div>`; return; }
  if (t.status === "used") { box.innerHTML = `<div class="notice"><b>ALREADY USED</b> — ${t.tokenId} was used at ${t.usedAt ? new Date(t.usedAt).toLocaleString() : "an earlier time"}. Do not serve again.</div>`; return; }
  if (markUsed) {
    try {
      const usedAt = new Date().toISOString();
      await fs.collection("tokens").doc(t.tokenId).update({ status: "used", usedAt });
      box.innerHTML = `<div class="notice green"><b>VALID — MARKED USED ✓</b><br>${t.tokenId} · ${t.studentName} · ${t.hall} · ${t.mealType} · ${t.date} · ${taka(t.price)}<br>Serve the meal. This token can never be used again.</div>`;
    } catch (e) {
      console.error(e);
      box.innerHTML = (e && e.code === "permission-denied")
        ? `<div class="notice"><b>ADMIN LOGIN REQUIRED</b> — only an Admin can mark a token as used. Please log in as Admin and try again.</div>`
        : `<div class="notice"><b>ERROR</b> — ${firebaseErrorMessage(e)}</div>`;
    }
    return;
  }
  box.innerHTML = `<div class="notice green"><b>VALID — UNUSED</b><br>${t.tokenId} · ${t.studentName} · ${t.hall} · ${t.mealType} · ${t.date} · ${taka(t.price)}<br><button class="btn" onclick="verifyToken('${t.tokenId}',true)">Mark as used &amp; serve</button></div>`;
}
$("#verify-form").addEventListener("submit", e=>{ e.preventDefault(); verifyToken($("#verify-input").value, false); });

// --- Admin ---
async function renderAdmin(){
  const u = me(); if (!u || u.role !== "admin") { show("home"); return; }
  startNotices();
  startChat();
  try {
    await seedHallsIfEmpty();
    const halls = await loadHalls();
    const today = todayStr();
    const [usersSnap, tokensSnap] = await Promise.all([
      fs.collection("users").where("role", "==", "student").get(),
      fs.collection("tokens").get()
    ]);
    const students = []; usersSnap.forEach(d => students.push(Object.assign({ uid: d.id }, d.data())));
    const tokens = []; tokensSnap.forEach(d => tokens.push(d.data()));
    adminTokensCache = tokens;
    const todays = tokens.filter(t => t.date === today && t.status !== "pending");
    const sales = todays.reduce((s,t) => s + Number(t.price || 0), 0);
    $("#stat-students").textContent = students.length;
    $("#stat-lunch").textContent = todays.filter(t => t.mealType === "lunch").length;
    $("#stat-dinner").textContent = todays.filter(t => t.mealType === "dinner").length;
    $("#stat-sales").textContent = taka(sales);
    // Pending approvals
    const pend = tokens.filter(t => t.status === "pending");
    $("#pending-list").innerHTML = pend.length ? pend.map(t=>`<tr><td>${t.tokenId}</td><td>${t.studentName} (${t.studentId})</td><td>${t.hall}</td><td>${t.mealType}</td><td>${t.date}</td><td>${taka(t.price)}</td><td><button class="btn small" onclick="approveToken('${t.tokenId}')">Approve</button> <button class="btn small danger" onclick="rejectToken('${t.tokenId}')">Reject</button></td></tr>`).join("") : `<tr><td colspan="7" class="muted">No pending payments.</td></tr>`;
    // Students (search filter applied client-side)
    const q = ($("#stu-search").value || "").toLowerCase();
    const filtered = students.filter(s => !q || (s.name + s.studentId + s.hall + s.email).toLowerCase().includes(q));
    $("#student-list").innerHTML = filtered.length ? filtered.map(s=>`<tr><td>${s.name}</td><td>${s.studentId}</td><td>${s.hall}</td><td>${s.email}</td><td>${tokens.filter(t => (t.ownerUid === s.uid || t.studentId === s.studentId) && t.status !== "pending").length}</td></tr>`).join("") : `<tr><td colspan="5" class="muted">No students match.</td></tr>`;
    // Prices
    $("#price-table").innerHTML = HALLS.map(h => { const x = halls[h]; return `<tr><td><b>${h}</b></td><td><input type="number" min="0" value="${x.lunchPrice}" id="lp-${h}"></td><td><input type="number" min="0" value="${x.dinnerPrice}" id="dp-${h}"></td></tr>`; }).join("");
    renderReport(tokens);
  } catch (e) {
    console.error(e);
    alert(firebaseErrorMessage(e));
  }
}
async function approveToken(id){
  try {
    await fs.collection("tokens").doc(id).update({ status: "unused", paymentStatus: "paid" });
    const pays = await fs.collection("payments").where("tokenId", "==", id).get();
    const batch = fs.batch();
    pays.forEach(d => batch.update(d.ref, { status: "paid" }));
    if (!pays.empty) await batch.commit();
    renderAdmin(); alert(id + " approved — now UNUSED.");
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}
async function rejectToken(id){
  if (!confirm("Reject and delete this pending token request?")) return;
  try { await fs.collection("tokens").doc(id).delete(); renderAdmin(); }
  catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}
async function savePrices(){
  try {
    const batch = fs.batch();
    HALLS.forEach(h => {
      batch.set(fs.collection("halls").doc(h),
        { name: h, lunchPrice: Number($("#lp-"+h).value) || 0, dinnerPrice: Number($("#dp-"+h).value) || 0, active: true }, { merge: true });
    });
    await batch.commit();
    renderAdmin(); alert("Prices updated for all halls.");
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}
function renderReport(tokensArg){
  const tokens = tokensArg || adminTokensCache;
  const month = todayStr().slice(0,7);
  const rows = tokens.filter(t => t.status !== "pending").slice().sort((a,b) => (b.date || "").localeCompare(a.date || ""));
  const byDate = {}; rows.forEach(t => { byDate[t.date] = byDate[t.date] || { lunch: 0, dinner: 0, total: 0 }; byDate[t.date][t.mealType]++; byDate[t.date].total += Number(t.price || 0); });
  const mRows = rows.filter(t => (t.date || "").startsWith(month));
  $("#report-summary").textContent = `${month}: ${mRows.length} tokens · ${taka(mRows.reduce((s,t) => s + Number(t.price || 0), 0))} total`;
  $("#report-list").innerHTML = Object.entries(byDate).slice(0,14).map(([d,v])=>`<tr><td>${d}</td><td>${v.lunch}</td><td>${v.dinner}</td><td>${taka(v.total)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">No sales yet.</td></tr>`;
}
async function exportCSV(){
  let tokens = adminTokensCache;
  try {
    if (!tokens.length) { const snap = await fs.collection("tokens").get(); tokens = []; snap.forEach(d => tokens.push(d.data())); }
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); return; }
  const rows = [["tokenId","studentId","studentName","hall","mealType","price","date","status","paymentMethod","paymentStatus"],
    ...tokens.map(t => [t.tokenId, t.studentId, t.studentName, t.hall, t.mealType, t.price, t.date, t.status, t.paymentMethod, t.paymentStatus])];
  const csv = rows.map(r => r.join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "hall-token-report.csv"; a.click();
}

// --- Notices (notice board) ---
// Same Firestore `notices` collection as the Flutter app, so a notice
// posted here shows in the app too (and the other way round). Rules:
// any signed-in user may READ the board; create/delete are admin-only.
// postNotice/deleteNotice ALSO check the role in the function, before
// any Firestore write — the hidden compose box is presentation only.
function escHtml(s){
  return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
// createdAt values come from BOTH clients: the website writes UTC ISO
// ("...Z"), older app versions wrote local time with no zone. Always
// sort by the parsed Date and display in LOCAL time — raw string order
// mixes the formats up and groups chat messages by sender, not time.
function fmtTime(iso){
  const d = new Date(iso || "");
  if (isNaN(d)) return "";
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function timeVal(iso){ const t = new Date(iso || "").getTime(); return isNaN(t) ? 0 : t; }
let noticesStarted = false;
function startNotices(){
  if (noticesStarted || !firebaseReady) return; noticesStarted = true;
  fs.collection("notices").onSnapshot(snap => {
    try {
      const list = []; snap.forEach(d => list.push(Object.assign({ id: d.id }, d.data())));
      list.sort((a,b) => timeVal(b.createdAt) - timeVal(a.createdAt));
      renderNoticeBoards(list);
    } catch (e) { console.error("Notices render:", e); noticeLoadError(e); }
  }, err => { console.warn("Notices listener:", err); noticeLoadError(err); });
}
function noticeLoadError(e){
  const html = `<p class="small" style="color:#b3261e">Notices could not be loaded: ${escHtml((e && e.message) || e || "")}</p>`;
  const s = $("#notice-board-student"); if (s) s.innerHTML = html;
  const a = $("#notice-board-admin"); if (a) a.innerHTML = html;
}
function renderNoticeBoards(list){
  const meta = n => `${escHtml(n.authorName || "Admin")} · ${fmtTime(n.createdAt).slice(0, 10)}`;
  const sEl = $("#notice-board-student");
  if (sEl) sEl.innerHTML = list.length
    ? list.slice(0, 5).map(n => `<div style="padding:8px 0;border-bottom:1px solid #eee"><div>${escHtml(n.message)}</div><div class="muted small">${meta(n)}</div></div>`).join("")
    : `<p class="muted small">No notices yet.</p>`;
  const aEl = $("#notice-board-admin");
  if (aEl) aEl.innerHTML = list.length
    ? list.map(n => `<div style="padding:8px 0;border-bottom:1px solid #eee"><div>${escHtml(n.message)}</div><div class="muted small">${meta(n)} <button class="btn small danger" style="float:right" onclick="deleteNotice('${n.id}')">Delete</button></div></div>`).join("")
    : `<p class="muted small">No notices yet — send the first one above.</p>`;
}
async function postNotice(){
  const u = me();
  if (!u || u.role !== "admin") { alert("ADMIN ONLY — only an admin can send a notice."); return; }
  const text = ($("#notice-text").value || "").trim();
  if (!text) { alert("Write the notice message first."); return; }
  try {
    await fs.collection("notices").add({ message: text, authorUid: u.uid, authorName: u.name, createdAt: new Date().toISOString() });
    $("#notice-text").value = "";
    alert("Notice sent — all users can see it now.");
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}
async function deleteNotice(id){
  const u = me();
  if (!u || u.role !== "admin") { alert("ADMIN ONLY — only an admin can delete a notice."); return; }
  if (!confirm("Delete this notice?")) return;
  try { await fs.collection("notices").doc(id).delete(); }
  catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}

// --- Messages (student ↔ admin chat) ---
// Same Firestore `messages` collection as the Flutter app. Every message
// carries the STUDENT's uid as studentUid (the thread key). Rules: a
// student reads/writes ONLY their own thread and only as themselves;
// any admin reads every thread and can reply in any of them.
// sendAdminReply() also checks the role in the function before writing.
let chatStarted = false;
let chatAll = [];              // messages visible to the signed-in user
let chatSelectedUid = null;    // admin: which thread is open
const chatStudentInfo = {};    // uid -> {name, studentId, hall} (from messages)
function startChat(){
  if (chatStarted || !firebaseReady || !me()) return; chatStarted = true;
  const isAdmin = me().role === "admin";
  const q = isAdmin ? fs.collection("messages")
                    : fs.collection("messages").where("studentUid", "==", me().uid);
  q.onSnapshot(snap => {
    try {
      chatAll = []; snap.forEach(d => chatAll.push(Object.assign({ id: d.id }, d.data())));
      chatAll.sort((a,b) => timeVal(a.createdAt) - timeVal(b.createdAt));
      chatAll.forEach(m => { chatStudentInfo[m.studentUid] = { name: m.studentName, studentId: m.studentId, hall: m.hall }; });
      renderChat();
    } catch (e) { console.error("Chat render:", e); chatLoadError(e); }
  }, err => { console.warn("Chat listener:", err); chatLoadError(err); });
}
function chatLoadError(e){
  const html = `<p class="small" style="color:#b3261e">Messages could not be loaded: ${escHtml((e && e.message) || e || "")}</p>`;
  const s = $("#chat-student"); if (s) s.innerHTML = html;
  const c = $("#chat-conversations"); if (c) c.innerHTML = html;
}
function chatBubble(m){
  const u = me(); const mine = u && m.senderUid === u.uid;
  const align = mine ? "text-align:right" : "text-align:left";
  const bg = mine ? "background:#d3f0e2" : "background:#f1f1f1";
  const who = mine ? "" : `<div class="small" style="font-weight:bold">${escHtml(m.senderName || "")}</div>`;
  const when = fmtTime(m.createdAt);
  return `<div style="${align};margin:4px 0"><span style="display:inline-block;${bg};padding:8px 12px;border-radius:12px;max-width:85%;text-align:left">${who}<div>${escHtml(m.text)}</div><div class="muted" style="font-size:10px">${escHtml(when)}</div></span></div>`;
}
function renderChat(){
  const u = me(); if (!u) return;
  const sEl = $("#chat-student");
  if (sEl && u.role !== "admin") {
    const mine = chatAll.slice(-30);
    sEl.innerHTML = mine.length ? mine.map(chatBubble).join("") : `<p class="muted small">No messages yet — say hello!</p>`;
    sEl.scrollTop = sEl.scrollHeight;
  }
  const cEl = $("#chat-conversations");
  if (cEl && u.role === "admin") {
    const threads = {};
    chatAll.forEach(m => { (threads[m.studentUid] = threads[m.studentUid] || []).push(m); });
    const summaries = Object.values(threads).sort((a,b) => timeVal(b[b.length-1].createdAt) - timeVal(a[a.length-1].createdAt));
    cEl.innerHTML = summaries.length ? summaries.map(list => {
      const last = list[list.length - 1]; const info = chatStudentInfo[last.studentUid] || {};
      const sel = last.studentUid === chatSelectedUid ? "background:#eef6ff;" : "";
      return `<div onclick="selectConversation('${last.studentUid}')" style="cursor:pointer;padding:8px;border-bottom:1px solid #eee;${sel}"><b>${escHtml(info.name || last.studentName || "")} (${escHtml(info.studentId || last.studentId || "")})</b><div class="muted small">${escHtml(info.hall || last.hall || "")} · ${escHtml(last.senderName || "")}: ${escHtml((last.text || "").slice(0, 40))}…</div></div>`;
    }).join("") : `<p class="muted small">No messages yet. When a student writes, the conversation appears here.</p>`;
    const tEl = $("#chat-admin-thread");
    if (tEl) {
      if (!chatSelectedUid) { tEl.innerHTML = `<p class="muted small">Select a student conversation on the left.</p>`; }
      else {
        const list = chatAll.filter(m => m.studentUid === chatSelectedUid);
        tEl.innerHTML = list.length ? list.map(chatBubble).join("") : `<p class="muted small">No messages in this thread yet.</p>`;
        tEl.scrollTop = tEl.scrollHeight;
      }
    }
  }
}
function selectConversation(uid){ chatSelectedUid = uid; renderChat(); }
// Floating Messenger-style chat window (student side): the button is
// shown only to students (see authButtons); this just opens/closes it.
function toggleChatPopup(){
  const pop = $("#chat-popup"); if (!pop) return;
  const opening = pop.style.display === "none";
  pop.style.display = opening ? "" : "none";
  if (opening) { startChat(); renderChat(); const inp = $("#chat-student-text"); if (inp) inp.focus(); }
}
async function sendStudentMessage(){
  const u = me(); if (!u) return;
  const text = ($("#chat-student-text").value || "").trim();
  if (!text) { alert("Write a message first."); return; }
  try {
    await fs.collection("messages").add({ studentUid: u.uid, studentName: u.name, studentId: u.studentId, hall: u.hall,
      senderUid: u.uid, senderRole: "student", senderName: u.name, text, createdAt: new Date().toISOString() });
    $("#chat-student-text").value = "";
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}
async function sendAdminReply(){
  const u = me();
  if (!u || u.role !== "admin") { alert("ADMIN ONLY — only an admin can reply."); return; }
  if (!chatSelectedUid) { alert("Select a student conversation first."); return; }
  const text = ($("#chat-admin-text").value || "").trim();
  if (!text) { alert("Write a reply first."); return; }
  const info = chatStudentInfo[chatSelectedUid] || {};
  try {
    await fs.collection("messages").add({ studentUid: chatSelectedUid, studentName: info.name || "", studentId: info.studentId || "", hall: info.hall || "",
      senderUid: u.uid, senderRole: "admin", senderName: u.name, text, createdAt: new Date().toISOString() });
    $("#chat-admin-text").value = "";
  } catch (e) { console.error(e); alert(firebaseErrorMessage(e)); }
}

// --- About / Contact ---
// "Send Email" on the About page: opens the visitor's own email app
// with the message pre-filled, addressed to the project owner. (There
// is no mail server in this project, so sending happens via mailto:.)
function sendContactEmail(){
  const name = ($("#contact-name").value || "").trim();
  const message = ($("#contact-message").value || "").trim();
  if (!message) { alert("Write your message first."); return; }
  const subject = encodeURIComponent("HallBite Contact" + (name ? " from " + name : ""));
  const body = encodeURIComponent((name ? "From: " + name + "\n\n" : "") + message);
  window.location.href = "mailto:wahidulhasanpiyal@gmail.com?subject=" + subject + "&body=" + body;
}

// Expose for inline onclick handlers. (The old demo-reset helper is gone —
// data now lives in Firestore, there is no demo data to reset.)
window.show = show; window.openAuth = openAuth; window.buyToken = buyToken; window.showTokenById = showTokenById;
window.verifyToken = verifyToken; window.approveToken = approveToken; window.rejectToken = rejectToken;
window.savePrices = savePrices; window.exportCSV = exportCSV;
window.postNotice = postNotice; window.deleteNotice = deleteNotice;
window.sendStudentMessage = sendStudentMessage; window.sendAdminReply = sendAdminReply;
window.selectConversation = selectConversation; window.toggleChatPopup = toggleChatPopup;
window.sendContactEmail = sendContactEmail;

// Init
$$(".nav [data-view]").forEach(b=>b.addEventListener("click", ()=>show(b.dataset.view)));
$("#stu-search")?.addEventListener("input", renderAdmin);
$("#chat-student-text")?.addEventListener("keydown", e=>{ if (e.key === "Enter") sendStudentMessage(); });
$("#chat-admin-text")?.addEventListener("keydown", e=>{ if (e.key === "Enter") sendAdminReply(); });
authButtons(); show("home");
