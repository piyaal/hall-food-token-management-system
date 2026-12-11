"use strict";
/* HallBite — Sales Dashboard (standalone page: dashboard.html)
   Same Firebase project and compat SDK as the main site (index.html).
   Firestore rules let only admins read all tokens, so this page:
   1) signs the user in with Firebase Authentication,
   2) reads their OWN users/{uid} doc and requires role === "admin"
      BEFORE any tokens/halls/users query is made,
   3) only then loads and aggregates the data. */
const $ = s => document.querySelector(s);
const taka = n => "৳" + Number(n || 0).toLocaleString("en-IN");
const todayStr = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const HALLS = ["BSMRH", "JAMH", "SJRH", "AKBH", "SJJIH"];

let auth = null, fs = null, profile = null;
let allTokens = [], studentCount = 0;

try {
  if (!window.firebase) throw new Error("Firebase SDK did not load — check your connection and reload.");
  if (!firebase.apps.length) firebase.initializeApp(window.HFT_FIREBASE_CONFIG);
  auth = firebase.auth(); fs = firebase.firestore();
} catch (e) {
  console.error(e);
  $("#login-msg").textContent = "Firebase did not load — check your connection and reload.";
}

function errMsg(e) {
  switch (e && e.code) {
    case "auth/invalid-email": return "That email address looks invalid.";
    case "auth/user-not-found": case "auth/wrong-password": case "auth/invalid-credential":
      return "Wrong email or password for an admin account.";
    case "auth/too-many-requests": return "Too many attempts — wait a bit and try again.";
    case "auth/unauthorized-domain":
      return "এই address থেকে login Firebase-এ allow করা নেই। Firebase Console → Authentication → Settings → Authorized domains-এ এই page-এর domain টা যোগ করো (localhost আর hallbite.web.app সাধারণত আগেই থাকে)।";
    case "permission-denied":
      return "Firestore permission denied. শুধু admin account দিয়েই সব token পড়া যায় — student account হলে হবে না।";
    default: return (e && e.message) ? e.message : "Something went wrong.";
  }
}

$("#login-form").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#login-msg"); msg.textContent = "";
  try {
    await auth.signInWithEmailAndPassword($("#login-email").value.trim().toLowerCase(), $("#login-pass").value);
  } catch (err) { console.error(err); msg.textContent = errMsg(err); }
});
$("#btn-logout").addEventListener("click", async () => { try { await auth.signOut(); } catch (e) { console.error(e); } });

if (auth) {
  auth.onAuthStateChanged(async user => {
    if (!user) { profile = null; showLogin(); return; }
    try {
      const doc = await fs.collection("users").doc(user.uid).get();   // own profile doc — allowed for any signed-in user
      const p = doc.exists ? doc.data() : null;
      if (!p || p.role !== "admin") {
        await auth.signOut();
        showLogin();
        $("#login-msg").textContent = "ADMIN ONLY — এই dashboard শুধু admin account দিয়ে খুলবে। Student account দিয়ে login করা যাবে না।";
        return;
      }
      profile = Object.assign({ uid: user.uid }, p);
      $("#who").textContent = `${profile.name} · ${profile.hall} · admin`;
      $("#view-login").classList.add("hidden");
      $("#view-dash").classList.remove("hidden");
      $("#btn-refresh").classList.remove("hidden");
      $("#btn-logout").classList.remove("hidden");
      loadData();
    } catch (err) { console.error(err); showLogin(); $("#login-msg").textContent = errMsg(err); }
  });
}
function showLogin() {
  $("#who").textContent = "";
  $("#view-dash").classList.add("hidden");
  $("#view-login").classList.remove("hidden");
  $("#btn-refresh").classList.add("hidden");
  $("#btn-logout").classList.add("hidden");
}

async function loadData() {
  if (!profile || profile.role !== "admin") return;   // role gate before any data read
  try {
    const [tokSnap, usrSnap] = await Promise.all([
      fs.collection("tokens").get(),
      fs.collection("users").where("role", "==", "student").get()
    ]);
    allTokens = tokSnap.docs.map(d => d.data());
    studentCount = usrSnap.size;
    render();
    $("#dash-note").textContent = "Last updated: " + new Date().toLocaleString() + " · Source: Firestore (HallBite) — tokens: " + allTokens.length;
  } catch (err) { console.error(err); $("#dash-note").textContent = errMsg(err); }
}

function filtered() {
  const hall = $("#f-hall").value, meal = $("#f-meal").value, scope = $("#f-scope").value;
  const date = scope === "today" ? todayStr() : (scope === "pick" ? $("#f-date").value : "");
  return allTokens.filter(t =>
    (!hall || t.hall === hall) &&
    (!meal || t.mealType === meal) &&
    (!date || t.date === date));
}
const isPaid = t => t.paymentStatus === "paid";
const isUnpaid = t => t.paymentStatus !== "paid" || t.status === "pending";

function render() {
  const list = filtered();
  const paid = list.filter(isPaid);
  const unpaid = list.filter(isUnpaid);
  $("#k-tokens").textContent = list.length;
  $("#k-revenue").textContent = taka(paid.reduce((s, t) => s + Number(t.price || 0), 0));
  const todayPaid = allTokens.filter(t => t.date === todayStr() && isPaid(t)
    && (!$("#f-hall").value || t.hall === $("#f-hall").value)
    && (!$("#f-meal").value || t.mealType === $("#f-meal").value));
  $("#k-today").textContent = taka(todayPaid.reduce((s, t) => s + Number(t.price || 0), 0));
  $("#k-unpaid").textContent = unpaid.length;
  $("#k-unpaid-amt").textContent = taka(unpaid.reduce((s, t) => s + Number(t.price || 0), 0));
  $("#k-used").textContent = list.filter(t => t.status === "used").length;
  $("#k-students").textContent = studentCount;

  // Sales by hall (bars) — always all halls, honoring meal/date filters only.
  const hall = $("#f-hall").value, meal = $("#f-meal").value, scope = $("#f-scope").value;
  const date = scope === "today" ? todayStr() : (scope === "pick" ? $("#f-date").value : "");
  const perHall = HALLS.map(h => {
    const ts = allTokens.filter(t => t.hall === h && (!meal || t.mealType === meal) && (!date || t.date === date));
    return { h, n: ts.length, rev: ts.filter(isPaid).reduce((s, t) => s + Number(t.price || 0), 0) };
  });
  const max = Math.max(1, ...perHall.map(x => x.n));
  $("#hall-bars").innerHTML = perHall.map(x =>
    `<div class="bar-row"><b>${x.h}</b><div class="bar-track"><div class="bar-fill" style="width:${Math.round(x.n / max * 100)}%"></div></div><span class="small">${x.n} tokens · ${taka(x.rev)}</span></div>`).join("");
  $("#hall-bars-note").textContent = hall ? `Hall filter is on (${hall}) — bars still show every hall for comparison.` : "";

  // Lunch vs Dinner donut (filtered list).
  const lunch = list.filter(t => t.mealType === "lunch").length;
  const dinner = list.filter(t => t.mealType === "dinner").length;
  const total = lunch + dinner;
  const pct = total ? Math.round(lunch / total * 100) : 0;
  $("#donut").style.background = total ? `conic-gradient(#f97316 0 ${pct}%, #2563eb ${pct}% 100%)` : "#eef0f3";
  $("#donut-legend").innerHTML = total
    ? `<p>🍱 <b>Lunch:</b> ${lunch} (${pct}%)</p><p>🍽️ <b>Dinner:</b> ${dinner} (${100 - pct}%)</p>`
    : "<p class='muted'>No tokens in this filter yet.</p>";

  // Unpaid follow-up list (filtered), newest meal date first.
  const rows = unpaid.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $("#unpaid-list").innerHTML = rows.length ? rows.map(t =>
    `<tr><td><code>${t.tokenId}</code></td><td>${t.studentName || ""}</td><td>${t.studentId || ""}</td><td>${t.hall}</td><td>${t.mealType}</td><td>${t.date}</td><td>${taka(t.price)}</td></tr>`).join("")
    : `<tr><td colspan="7" class="muted">Nothing unpaid in this filter 🎉</td></tr>`;

  // Recent tokens (filtered), latest created first.
  const recent = list.slice().sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 15);
  $("#recent-list").innerHTML = recent.length ? recent.map(t =>
    `<tr><td><code>${t.tokenId}</code></td><td>${t.studentName || ""}</td><td>${t.hall}</td><td>${t.mealType}</td><td>${t.date}</td><td>${taka(t.price)}</td><td>${t.status}</td><td>${t.paymentStatus}</td></tr>`).join("")
    : `<tr><td colspan="8" class="muted">No tokens yet.</td></tr>`;
}

["f-hall", "f-meal", "f-scope"].forEach(id => $("#" + id).addEventListener("change", () => {
  $("#f-date-wrap").classList.toggle("hidden", $("#f-scope").value !== "pick");
  render();
}));
$("#f-date").addEventListener("change", render);
