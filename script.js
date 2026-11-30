/*====================================================
    NEXTHIRE AI - MAIN JAVASCRIPT
====================================================*/




/*====================================================
    BACKEND API BASE
    Works both when index.html is opened directly and
    when Flask serves the frontend.
====================================================*/
const API_BASE =
    window.location.protocol === "file:"
        ? "http://127.0.0.1:5000"
        : window.location.origin;


/*====================================================
    FIREBASE AUTHENTICATION + USER PROFILE
====================================================*/

window.nextHireCurrentUser = null;
window.nextHireUserProfile = null;

let resolveNextHireAuth;
window.nextHireAuthReady = new Promise(resolve => {
    resolveNextHireAuth = resolve;
});

function setAuthNotice(message, type = "error") {
    const notice = document.getElementById("authNotice");
    if (!notice) return;
    notice.textContent = message || "";
    notice.className = "auth-notice " + type;
    notice.hidden = !message;
}

function showAuthPanel(mode) {
    const signup = document.getElementById("signupPanel");
    const login = document.getElementById("loginPanel");
    if (!signup || !login) return;

    signup.hidden = mode !== "signup";
    login.hidden = mode !== "login";
    setAuthNotice("");
}

function lockDashboard() {
    const dashboard = document.querySelector(".dashboard");
    const authScreen = document.getElementById("authScreen");
    if (dashboard) dashboard.classList.add("auth-locked");
    if (authScreen) authScreen.style.display = "grid";
}

function unlockDashboard() {
    const dashboard = document.querySelector(".dashboard");
    const authScreen = document.getElementById("authScreen");
    if (dashboard) dashboard.classList.remove("auth-locked");
    if (authScreen) authScreen.style.display = "none";
}

function authErrorMessage(error) {
    const code = error && error.code ? error.code : "";
    const messages = {
        "auth/email-already-in-use": "An account with this email already exists. Please login.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/weak-password": "Password should contain at least 6 characters.",
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/user-not-found": "No account was found with this email.",
        "auth/wrong-password": "Incorrect email or password.",
        "auth/too-many-requests": "Too many attempts. Please wait and try again."
    };
    return messages[code] || (error && error.message) || "Authentication failed.";
}

async function getAuthToken() {
    const user = window.nextHireCurrentUser;
    if (!user) throw new Error("Please login to continue.");
    return user.getIdToken();
}

window.nextHireAuthFetch = async function(url, options = {}) {
    await window.nextHireAuthReady;

    if (!window.nextHireCurrentUser) {
        throw new Error("Please login to continue.");
    }

    const token = await getAuthToken();

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", "Bearer " + token);

    return fetch(url, {
        ...options,
        headers
    });
};

async function loadCurrentProfile() {
    const user = window.nextHireCurrentUser;
    if (!user) {
        throw new Error("Please login to continue.");
    }

    // Firebase sessions can contain an old ID token after a long-running tab.
    // Try the cached token first, then refresh and retry once if the backend rejects it.
    let token = await user.getIdToken();
    let response = await fetch(`${API_BASE}/auth/profile`, {
        headers: { "Authorization": "Bearer " + token }
    });

    if (response.status === 401) {
        token = await user.getIdToken(true);
        response = await fetch(`${API_BASE}/auth/profile`, {
            headers: { "Authorization": "Bearer " + token }
        });
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        if (response.status === 401) {
            throw new Error(
                "Firebase rejected the login session. Sign in again. If this keeps happening, make sure the Firebase Web config and firebase-service-account.json belong to the same Firebase project."
            );
        }
        throw new Error(data.error || "Unable to load your profile.");
    }

    window.nextHireUserProfile = data.user;
    applyDashboardProfile(data.user);
    return data.user;
}

function applyDashboardProfile(user) {
    if (!user) return;

    const name = user.name || "User";
    const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase() || "U";

    const welcome = document.getElementById("welcomeName");
    const photo = document.getElementById("admitPhoto");
    const avatar = document.getElementById("topbarAvatar");
    const candidate = document.getElementById("candidateId");
    const track = document.getElementById("admitTrack");

    if (welcome) welcome.textContent = `Welcome back, ${name} 👋`;
    if (photo) photo.textContent = initials;
    if (avatar) avatar.textContent = initials;
    if (candidate) candidate.textContent = user.candidateId || "NHA-2026-0000";
    if (track) {
        track.textContent =
            `${user.track || "Software Engineering Track"} · Batch ${user.batch || "2026"}`;
    }

    const scoreMap = [
        ["resume", "resumeScore", "resumeTrend"],
        ["coding", "codingScore", "codingTrend"],
        ["interview", "interviewScore", "interviewTrend"]
    ];

    scoreMap.forEach(([key, scoreId, trendId]) => {
        const scoreEl = document.getElementById(scoreId);
        const trendEl = document.getElementById(trendId);
        const score = Number(user[scoreId] || 0);
        const delta = Number((user.trends || {})[key] || 0);

        if (scoreEl) scoreEl.textContent = score;
        if (trendEl) {
            trendEl.textContent =
                `${delta > 0 ? "▲" : delta < 0 ? "▼" : "—"} ${Math.abs(delta)}% this week`;
            trendEl.classList.toggle("up", delta > 0);
            trendEl.classList.toggle("down", delta < 0);
        }
    });

    const adminBtn = document.getElementById("adminDashboardBtn");
    if (adminBtn) adminBtn.hidden = user.role !== "admin";
}

window.nextHireUpdateScore = async function(type, score, extra = {}) {
    try {
        const response = await window.nextHireAuthFetch(
            `${API_BASE}/score/update`,
            {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    type,
                    score,
                    ...extra
                })
            }
        );

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to update score.");

        if (data.user) {
            window.nextHireUserProfile = data.user;
            applyDashboardProfile(data.user);
        }

        return data;
    } catch (error) {
        console.error("Score update error:", error);
        return null;
    }
};

let nextHireAdminUsers = [];
let nextHireAdminCodingActivity = [];

function formatDateTime(value) {
    if (!value) return "Never";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString([], {dateStyle: "medium", timeStyle: "short"});
}

function renderAdminUsers() {
    const body = document.getElementById("adminUsersBody");
    const search = (document.getElementById("adminUserSearch")?.value || "").trim().toLowerCase();
    const sort = document.getElementById("adminUserSort")?.value || "lastLogin";
    if (!body) return;

    let rows = nextHireAdminUsers.filter(user =>
        [user.name, user.email, user.candidateId, user.batch].some(value =>
            String(value || "").toLowerCase().includes(search)
        )
    );

    rows.sort((a, b) => {
        if (sort === "name") return String(a.name || "").localeCompare(String(b.name || ""));
        if (sort === "score") return Number(b.combinedScore || 0) - Number(a.combinedScore || 0);
        if (sort === "coding") return Number(b.codingSolved || 0) - Number(a.codingSolved || 0);
        return new Date(b.lastLogin || 0) - new Date(a.lastLogin || 0);
    });

    if (!rows.length) {
        body.innerHTML = `<tr><td colspan="11" class="table-state">No users match your search.</td></tr>`;
        return;
    }

    body.innerHTML = rows.map(user => `
        <tr>
            <td>#${Number(user.rank || 0)}</td>
            <td><strong>${escapeAuthHTML(user.name)}</strong><small class="table-muted">${escapeAuthHTML(user.candidateId || "")}</small></td>
            <td>${escapeAuthHTML(user.email)}</td>
            <td>${escapeAuthHTML(formatDateTime(user.lastLogin))}</td>
            <td>${escapeAuthHTML(user.batch)}</td>
            <td>${Number(user.resumeScore || 0)}</td>
            <td>${Number(user.codingScore || 0)}</td>
            <td>${Number(user.codingAttempted || 0)} / ${Number(user.codingSolved || 0)}</td>
            <td>${escapeAuthHTML(formatDateTime(user.lastCodingActivity))}</td>
            <td>${Number(user.interviewScore || 0)}</td>
            <td><strong>${Number(user.combinedScore || 0)}</strong></td>
        </tr>
    `).join("");
}

function renderAdminCodingActivity() {
    const body = document.getElementById("adminCodingBody");
    const search = (document.getElementById("adminCodingSearch")?.value || "").trim().toLowerCase();
    const sort = document.getElementById("adminCodingSort")?.value || "date";
    if (!body) return;

    const rows = nextHireAdminCodingActivity.filter(item =>
        [item.name, item.email, item.questionTitle, item.questionId, item.language, item.difficulty]
            .some(value => String(value || "").toLowerCase().includes(search))
    );

    rows.sort((a, b) => {
        if (sort === "name") return String(a.name || "").localeCompare(String(b.name || ""));
        if (sort === "result") return Number(b.correct) - Number(a.correct);
        return new Date(b.date || 0) - new Date(a.date || 0);
    });

    if (!rows.length) {
        body.innerHTML = `<tr><td colspan="6" class="table-state">No coding activity found yet.</td></tr>`;
        return;
    }

    body.innerHTML = rows.map(item => `
        <tr>
            <td><strong>${escapeAuthHTML(item.name)}</strong><small class="table-muted">${escapeAuthHTML(item.email)}</small></td>
            <td>${escapeAuthHTML(item.questionTitle || item.questionId || "Untitled")}</td>
            <td>${escapeAuthHTML(item.language || "-")}</td>
            <td>${escapeAuthHTML(item.difficulty || "-")}</td>
            <td><span class="activity-result ${item.correct ? "solved" : "attempted"}">${item.correct ? "Solved" : "Attempted"}</span></td>
            <td>${escapeAuthHTML(formatDateTime(item.date))}</td>
        </tr>
    `).join("");
}

async function openAdminDashboard() {
    const panel = document.getElementById("adminDashboard");
    if (!panel) return;

    panel.hidden = false;
    const body = document.getElementById("adminUsersBody");
    const codingBody = document.getElementById("adminCodingBody");
    if (body) body.innerHTML = `<tr><td colspan="11" class="table-state">Loading users...</td></tr>`;
    if (codingBody) codingBody.innerHTML = `<tr><td colspan="6" class="table-state">Loading coding activity...</td></tr>`;

    try {
        const response = await window.nextHireAuthFetch(`${API_BASE}/admin/dashboard`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Admin access denied.");

        nextHireAdminUsers = data.users || [];
        nextHireAdminCodingActivity = data.codingActivity || [];

        document.getElementById("adminTotalUsers").textContent = data.stats.totalUsers ?? 0;
        document.getElementById("adminTotalInterviews").textContent = data.stats.totalMockInterviews ?? 0;
        document.getElementById("adminTotalCoding").textContent = data.stats.totalCodingAttempts ?? 0;
        document.getElementById("adminTotalSolved").textContent = data.stats.totalCodingSolved ?? 0;

        renderAdminUsers();
        renderAdminCodingActivity();
    } catch (error) {
        if (body) body.innerHTML = `<tr><td colspan="11" class="table-state error">${escapeAuthHTML(error.message || "Unable to load users.")}</td></tr>`;
        if (codingBody) codingBody.innerHTML = `<tr><td colspan="6" class="table-state error">Unable to load coding activity.</td></tr>`;
    }
}

async function openLeaderboard() {
    const panel = document.getElementById("leaderboardSection");
    if (!panel) return;
    panel.hidden = false;
    const body = document.getElementById("leaderboardBody");
    if (body) body.innerHTML = `<tr><td colspan="5" class="table-state">Loading leaderboard...</td></tr>`;

    try {
        const response = await window.nextHireAuthFetch(`${API_BASE}/leaderboard`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load leaderboard.");

        const currentUid = window.nextHireCurrentUser ? window.nextHireCurrentUser.uid : "";
        const rows = data.leaderboard || [];
        if (!rows.length) {
            body.innerHTML = `<tr><td colspan="5" class="table-state">No leaderboard data yet.</td></tr>`;
            return;
        }
        body.innerHTML = rows.map(row => `
            <tr class="${row.uid === currentUid ? "current-user-row" : ""}">
                <td>#${row.rank}</td>
                <td>${escapeAuthHTML(row.name)}${row.uid === currentUid ? ' <span class="you-badge">You</span>' : ""}</td>
                <td>${escapeAuthHTML(row.batch)}</td>
                <td>${escapeAuthHTML(row.track)}</td>
                <td><strong>${Number(row.score || 0)}</strong></td>
            </tr>
        `).join("");
    } catch (error) {
        if (body) body.innerHTML = `<tr><td colspan="5" class="table-state error">${escapeAuthHTML(error.message || "Unable to load leaderboard.")}</td></tr>`;
    }
}

async function loadDashboardLeaderboard() {
    const container = document.getElementById("dashboardLeaderboardList");
    if (!container) return;
    try {
        const response = await window.nextHireAuthFetch(`${API_BASE}/leaderboard`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load leaderboard.");
        const currentUid = window.nextHireCurrentUser?.uid || "";
        const rows = data.leaderboard || [];
        if (!rows.length) {
            container.innerHTML = `<div class="dashboard-empty">No leaderboard data yet. Complete some practice to appear here.</div>`;
            return;
        }
        const max = Math.max(...rows.map(r => Number(r.score || 0)), 1);
        container.innerHTML = rows.slice(0, 8).map(row => `
            <div class="dashboard-leader ${row.uid === currentUid ? "is-current" : ""}">
                <span class="dashboard-rank">${row.rank}</span>
                <span class="dashboard-leader-name">${escapeAuthHTML(row.name)}${row.uid === currentUid ? ' <small class="you-badge">You</small>' : ""}</span>
                <span class="dashboard-leader-bar"><i style="width:${Math.max(4, Math.round((Number(row.score || 0) / max) * 100))}%"></i></span>
                <strong>${Number(row.score || 0)}</strong>
            </div>
        `).join("");
    } catch (error) {
        container.innerHTML = `<div class="dashboard-empty error">${escapeAuthHTML(error.message || "Unable to load leaderboard.")}</div>`;
    }
}

async function loadDashboardProgress() {
    const message = document.getElementById("progressMessage");
    try {
        const response = await window.nextHireAuthFetch(`${API_BASE}/dashboard/progress`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load progress.");

        const lesson = data.lessons || {};
        const coding = data.coding || {};
        const interview = data.interview || {};

        const setProgress = (prefix, value) => {
            const pct = Math.max(0, Math.min(100, Number(value || 0)));
            const pctEl = document.getElementById(`progress${prefix}Percent`);
            const barEl = document.getElementById(`progress${prefix}Bar`);
            if (pctEl) pctEl.textContent = `${pct}%`;
            if (barEl) barEl.style.width = `${pct}%`;
        };

        setProgress("Lessons", lesson.percent);
        setProgress("Coding", coding.percent);
        setProgress("Interview", interview.percent);

        document.getElementById("progressLessonsText").textContent =
            lesson.total ? `${lesson.completed} of ${lesson.total} lessons completed` : "No lessons completed yet";
        document.getElementById("progressCodingText").textContent =
            `${coding.solved || 0} solved / ${coding.attempted || 0} attempted`;
        document.getElementById("progressInterviewText").textContent =
            interview.evaluated ? `${interview.evaluated} AI evaluations • ${interview.percent}% average` : "No interview evaluations yet";
        if (message) message.textContent = data.message || "Keep going — your preparation is being tracked.";
    } catch (error) {
        if (message) message.textContent = error.message || "Unable to load progress.";
    }
}


function escapeAuthHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

async function initializeNextHireAuth() {
    lockDashboard();

    if (!window.firebase) {
        setAuthNotice("Firebase Authentication SDK could not be loaded.");
        resolveNextHireAuth(null);
        return;
    }

    try {
        const configResponse = await fetch(`${API_BASE}/firebase-config`);
        const configData = await configResponse.json();

        if (!configResponse.ok || !configData.configured) {
            throw new Error(
                configData.error ||
                "Firebase Web Authentication is not configured."
            );
        }

        if (!firebase.apps.length) {
            firebase.initializeApp(configData.config);
        }

        const auth = firebase.auth();

        await auth.setPersistence(
            firebase.auth.Auth.Persistence.LOCAL
        );

        auth.onAuthStateChanged(async user => {
            window.nextHireCurrentUser = user;

            if (!user) {
                const hasSignedUp =
                    localStorage.getItem("nh_has_signed_up") === "true";

                showAuthPanel(hasSignedUp ? "login" : "signup");
                lockDashboard();
                resolveNextHireAuth(null);
                return;
            }

            try {
                const profile = await loadCurrentProfile();
                unlockDashboard();
                document.dispatchEvent(new CustomEvent("nexthire-authenticated"));
                resolveNextHireAuth(profile);
            } catch (error) {
                console.error("Profile loading error:", error);
                await auth.signOut();
                setAuthNotice(error.message);
                showAuthPanel("login");
                lockDashboard();
                resolveNextHireAuth(null);
            }
        });

        document.getElementById("signupForm")?.addEventListener("submit", async event => {
            event.preventDefault();

            const name = document.getElementById("signupName").value.trim();
            const email = document.getElementById("signupEmail").value.trim();
            const password = document.getElementById("signupPassword").value;
            const confirm = document.getElementById("signupConfirm").value;
            const college = document.getElementById("signupCollege").value.trim();
            const branch = document.getElementById("signupBranch").value.trim();
            const batch = document.getElementById("signupBatch").value.trim() || "2026";

            if (password !== confirm) {
                setAuthNotice("Passwords do not match.");
                return;
            }

            try {
                setAuthNotice("Creating your account...", "success");
                const result = await auth.createUserWithEmailAndPassword(email, password);
                await result.user.updateProfile({displayName: name});

                const token = await result.user.getIdToken();
                const response = await fetch(`${API_BASE}/auth/profile`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": "Bearer " + token
                    },
                    body: JSON.stringify({
                        name, college, branch, batch,
                        track: "Software Engineering Track"
                    })
                });

                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "Unable to create profile.");

                localStorage.setItem("nh_has_signed_up", "true");
                window.nextHireUserProfile = data.user;
                applyDashboardProfile(data.user);
                unlockDashboard();
                document.dispatchEvent(new CustomEvent("nexthire-authenticated"));
            } catch (error) {
                setAuthNotice(authErrorMessage(error));
            }
        });

        document.getElementById("loginForm")?.addEventListener("submit", async event => {
            event.preventDefault();

            const email = document.getElementById("loginEmail").value.trim();
            const password = document.getElementById("loginPassword").value;

            try {
                setAuthNotice("Logging in...", "success");
                const credential = await auth.signInWithEmailAndPassword(email, password);
                // Ensure the backend receives a fresh Firebase ID token.
                await credential.user.getIdToken(true);
                localStorage.setItem("nh_has_signed_up", "true");
            } catch (error) {
                setAuthNotice(authErrorMessage(error));
            }
        });

        document.getElementById("forgotPasswordBtn")?.addEventListener("click", async () => {
            const email = document.getElementById("loginEmail").value.trim();

            if (!email) {
                setAuthNotice("Enter your email first, then click Forgot password.");
                return;
            }

            try {
                await auth.sendPasswordResetEmail(email);
                setAuthNotice("Password reset email sent. Check your inbox.", "success");
            } catch (error) {
                setAuthNotice(authErrorMessage(error));
            }
        });

        document.getElementById("showLoginBtn")?.addEventListener("click", () => showAuthPanel("login"));
        document.getElementById("showSignupBtn")?.addEventListener("click", () => showAuthPanel("signup"));

        document.getElementById("logoutBtn")?.addEventListener("click", async () => {
            await auth.signOut();
        });

        document.getElementById("adminDashboardBtn")?.addEventListener("click", openAdminDashboard);
        document.getElementById("closeAdminDashboard")?.addEventListener("click", () => {
            document.getElementById("adminDashboard").hidden = true;
        });

        document.getElementById("closeLeaderboard")?.addEventListener("click", () => {
            document.getElementById("leaderboardSection").hidden = true;
        });

        document.getElementById("topbarAvatar")?.addEventListener("click", () => {
            const profile = window.nextHireUserProfile;
            if (profile) {
                alert(
                    `${profile.name}\n${profile.email}\n${profile.candidateId || ""}\n${profile.track || ""}`
                );
            }
        });

    } catch (error) {
        console.error("Firebase Auth initialization error:", error);
        setAuthNotice(error.message || "Unable to initialize Firebase Authentication.");
        showAuthPanel("signup");
        resolveNextHireAuth(null);
    }
}

document.getElementById("adminUserSearch")?.addEventListener("input", renderAdminUsers);
document.getElementById("adminUserSort")?.addEventListener("change", renderAdminUsers);
document.getElementById("adminCodingSearch")?.addEventListener("input", renderAdminCodingActivity);
document.getElementById("adminCodingSort")?.addEventListener("change", renderAdminCodingActivity);

document.addEventListener("nexthire-authenticated", () => {
    loadDashboardProgress();
    loadDashboardLeaderboard();
});

initializeNextHireAuth();


/*====================================================
    SIDEBAR / MOBILE MENU
====================================================*/

const menuBtn =
    document.getElementById("menuToggle") ||
    document.querySelector(".menu-btn");

const sidebar =
    document.querySelector(".sidebar");

if (menuBtn && sidebar) {

    menuBtn.addEventListener("click", () => {

        sidebar.classList.toggle("active");

    });

}


/*====================================================
    AI CHATBOT
====================================================*/

const sendBtn =
    document.getElementById("sendBtn");

const chatBox =
    document.querySelector(".chat-box");

const input =
    document.querySelector(".chat-input input");


async function sendMessage(customQuestion = null) {

    if (!input || !chatBox) {
        return;
    }


    const text =
        customQuestion !== null
            ? customQuestion.trim()
            : input.value.trim();


    if (text === "") {
        return;
    }


    /* USER MESSAGE */

    const userMessage =
        document.createElement("div");

    userMessage.className =
        "user-message";

    userMessage.textContent =
        text;

    chatBox.appendChild(
        userMessage
    );

    input.value = "";

    chatBox.scrollTop =
        chatBox.scrollHeight;


    /* AI LOADING MESSAGE */

    const botMessage =
        document.createElement("div");

    botMessage.className =
        "bot-message";

    botMessage.textContent =
        "🤖 Thinking...";

    chatBox.appendChild(
        botMessage
    );

    chatBox.scrollTop =
        chatBox.scrollHeight;


    /* SEND REQUEST */

    try {

        const response =
            await fetch(
                `${API_BASE}/ask`,
                {
                    method: "POST",

                    headers: {
                        "Content-Type":
                            "application/json"
                    },

                    body: JSON.stringify({
                        question: text
                    })
                }
            );


        let data = {};

        try {

            data =
                await response.json();

        } catch {

            data = {};

        }


        if (!response.ok) {

            throw new Error(
                data.error ||
                "AI request failed."
            );

        }


        botMessage.textContent =
            "🤖 " +
            (
                data.answer ||
                "No answer received."
            );


    } catch (error) {

        console.error(
            "Chatbot Error:",
            error
        );


        const message = error && error.message
            ? error.message
            : "Unable to connect to AI server.";

        botMessage.textContent =
            "❌ " + message;

    }


    chatBox.scrollTop =
        chatBox.scrollHeight;

}


/*====================================================
    SEND BUTTON
====================================================*/

if (sendBtn) {

    sendBtn.addEventListener(
        "click",
        () => sendMessage()
    );

}


/*====================================================
    ENTER KEY
====================================================*/

if (input) {

    input.addEventListener(
        "keydown",
        function (event) {

            if (event.key === "Enter") {

                event.preventDefault();

                sendMessage();

            }

        }
    );

}


/*====================================================
    CHATBOT SUGGESTIONS
====================================================*/

document
    .querySelectorAll(".suggestions button")
    .forEach(button => {

        button.addEventListener(
            "click",
            () => {

                const question =
                    button.innerText.trim();

                sendMessage(
                    question
                );

            }
        );

    });


/*====================================================
    OPEN INTERVIEW ASSISTANT
====================================================*/

function openInterviewAssistant() {

    const chatbot =
        document.querySelector(
            ".chatbot"
        );


    if (chatbot) {

        chatbot.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    }

}


/*====================================================
    RESUME BUILDER
====================================================*/


/*====================================================
    ESCAPE HTML
====================================================*/

function escapeHtml(value) {

    return String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}


/*====================================================
    GET ELEMENT VALUE
====================================================*/

function getInputValue(id) {

    const element =
        document.getElementById(id);


    if (!element) {
        return "";
    }


    return (
        element.value || ""
    ).trim();

}


/*====================================================
    GET ELEMENT VALUE BY SELECTOR
====================================================*/

function getElementValue(
    parent,
    selector
) {

    const element =
        parent.querySelector(selector);


    if (!element) {
        return "";
    }


    return (
        element.value || ""
    ).trim();

}


/*====================================================
    COLLECT RESUME DATA
====================================================*/

function collectResumeData() {


    /*----------------------------------------------
        PERSONAL INFORMATION
    ----------------------------------------------*/

    const personal = {

        fullName:
            getInputValue(
                "resumeName"
            ),

        email:
            getInputValue(
                "resumeEmail"
            ),

        phone:
            getInputValue(
                "resumePhone"
            ),

        location:
            getInputValue(
                "resumeLocation"
            ),

        linkedin:
            getInputValue(
                "resumeLinkedin"
            ),

        github:
            getInputValue(
                "resumeGithub"
            )

    };


    /*----------------------------------------------
        PROFESSIONAL SUMMARY
    ----------------------------------------------*/

    const summary =
        getInputValue(
            "resumeSummary"
        );


    /*----------------------------------------------
        EDUCATION
    ----------------------------------------------*/

    const education = [];

    document
        .querySelectorAll(
            ".education-entry"
        )
        .forEach(entry => {

            const item = {

                degree:
                    getElementValue(
                        entry,
                        ".education-degree"
                    ),

                college:
                    getElementValue(
                        entry,
                        ".education-college"
                    ),

                year:
                    getElementValue(
                        entry,
                        ".education-year"
                    ),

                cgpa:
                    getElementValue(
                        entry,
                        ".education-score"
                    )

            };


            if (
                item.degree ||
                item.college ||
                item.year ||
                item.cgpa
            ) {

                education.push(item);

            }

        });


    /*----------------------------------------------
        SKILLS
    ----------------------------------------------*/

    const skills = {

        programming:
            getInputValue(
                "resumeProgramming"
            ),

        technical:
            getInputValue(
                "resumeTechnical"
            ),

        soft:
            getInputValue(
                "resumeSoft"
            )

    };


    /*----------------------------------------------
        PROJECTS
    ----------------------------------------------*/

    const projects = [];

    document
        .querySelectorAll(
            ".project-entry"
        )
        .forEach(entry => {

            const item = {

                name:
                    getElementValue(
                        entry,
                        ".project-name"
                    ),

                technologies:
                    getElementValue(
                        entry,
                        ".project-tech"
                    ),

                description:
                    getElementValue(
                        entry,
                        ".project-description"
                    ),

                link:
                    getElementValue(
                        entry,
                        ".project-link"
                    )

            };


            if (
                item.name ||
                item.technologies ||
                item.description ||
                item.link
            ) {

                projects.push(item);

            }

        });


    /*----------------------------------------------
        EXPERIENCE
    ----------------------------------------------*/

    const experience = [];

    document
        .querySelectorAll(
            ".experience-entry"
        )
        .forEach(entry => {

            const item = {

                company:
                    getElementValue(
                        entry,
                        ".experience-company"
                    ),

                role:
                    getElementValue(
                        entry,
                        ".experience-role"
                    ),

                start:
                    getElementValue(
                        entry,
                        ".experience-start"
                    ),

                end:
                    getElementValue(
                        entry,
                        ".experience-end"
                    ),

                description:
                    getElementValue(
                        entry,
                        ".experience-description"
                    )

            };


            if (
                item.company ||
                item.role ||
                item.start ||
                item.end ||
                item.description
            ) {

                experience.push(item);

            }

        });


    /*----------------------------------------------
        CERTIFICATIONS
    ----------------------------------------------*/

    const certifications = [];

    document
        .querySelectorAll(
            ".certification-entry"
        )
        .forEach(entry => {

            const item = {

                certificate:
                    getElementValue(
                        entry,
                        ".certificate-name"
                    ),

                organization:
                    getElementValue(
                        entry,
                        ".certificate-org"
                    ),

                year:
                    getElementValue(
                        entry,
                        ".certificate-year"
                    )

            };


            if (
                item.certificate ||
                item.organization ||
                item.year
            ) {

                certifications.push(item);

            }

        });


    /*----------------------------------------------
        ACHIEVEMENTS
    ----------------------------------------------*/

    const achievements = [];

    document
        .querySelectorAll(
            ".achievement"
        )
        .forEach(element => {

            const value =
                (
                    element.value || ""
                ).trim();


            if (value !== "") {

                achievements.push(
                    value
                );

            }

        });


    document
        .querySelectorAll(
            ".achievement-input"
        )
        .forEach(element => {

            const value =
                (
                    element.value || ""
                ).trim();


            if (
                value !== "" &&
                !achievements.includes(value)
            ) {

                achievements.push(
                    value
                );

            }

        });


    return {

        personal,

        summary,

        education,

        skills,

        projects,

        experience,

        certifications,

        achievements

    };

}


/*====================================================
    GENERATE RESUME PREVIEW
====================================================*/

function generateResumePreview() {

    const resume =
        collectResumeData();


    const preview =
        document.getElementById(
            "resumePreview"
        );


    const previewStatus =
        document.getElementById(
            "previewStatus"
        );


    if (!preview) {

        console.error(
            "resumePreview element not found."
        );

        return;

    }


    /* VALIDATION */

    if (
        !resume.personal.fullName ||
        !resume.personal.email
    ) {

        alert(
            "Please enter your Full Name and Email first."
        );

        return;

    }


    let html = "";


    /*----------------------------------------------
        HEADER
    ----------------------------------------------*/

    html += `

        <div class="resume-header">

            <h1>
                ${escapeHtml(
                    resume.personal.fullName
                )}
            </h1>

            <p>

                ${escapeHtml(
                    resume.personal.email
                )}

                ${
                    resume.personal.phone
                    ? " | " +
                      escapeHtml(
                          resume.personal.phone
                      )
                    : ""
                }

                ${
                    resume.personal.location
                    ? " | " +
                      escapeHtml(
                          resume.personal.location
                      )
                    : ""
                }

            </p>

            ${
                resume.personal.linkedin ||
                resume.personal.github
                ? `
                    <p>

                        ${
                            resume.personal.linkedin
                            ? escapeHtml(
                                resume.personal.linkedin
                            )
                            : ""
                        }

                        ${
                            resume.personal.github
                            ? (
                                resume.personal.linkedin
                                ? " | "
                                : ""
                              ) +
                              escapeHtml(
                                  resume.personal.github
                              )
                            : ""
                        }

                    </p>
                `
                : ""
            }

        </div>

    `;


    /*----------------------------------------------
        SUMMARY
    ----------------------------------------------*/

    if (resume.summary) {

        html += `

            <div class="resume-section">

                <h2>
                    Professional Summary
                </h2>

                <p>
                    ${escapeHtml(
                        resume.summary
                    )}
                </p>

            </div>

        `;

    }


    /*----------------------------------------------
        EDUCATION
    ----------------------------------------------*/

    if (
        resume.education.length > 0
    ) {

        html += `

            <div class="resume-section">

                <h2>
                    Education
                </h2>

        `;


        resume.education.forEach(item => {

            html += `

                <div class="resume-item">

                    ${
                        item.degree
                        ? `
                            <strong>
                                ${escapeHtml(
                                    item.degree
                                )}
                            </strong>
                        `
                        : ""
                    }

                    ${
                        item.college
                        ? `
                            <p>
                                ${escapeHtml(
                                    item.college
                                )}

                                ${
                                    item.year
                                    ? " | " +
                                      escapeHtml(
                                          item.year
                                      )
                                    : ""
                                }

                                ${
                                    item.cgpa
                                    ? " | " +
                                      escapeHtml(
                                          item.cgpa
                                      )
                                    : ""
                                }

                            </p>
                        `
                        : ""
                    }

                </div>

            `;

        });


        html += `

            </div>

        `;

    }


    /*----------------------------------------------
        SKILLS
    ----------------------------------------------*/

    if (
        resume.skills.programming ||
        resume.skills.technical ||
        resume.skills.soft
    ) {

        html += `

            <div class="resume-section">

                <h2>
                    Skills
                </h2>

                ${
                    resume.skills.programming
                    ? `
                        <p>
                            <strong>
                                Programming:
                            </strong>

                            ${escapeHtml(
                                resume.skills.programming
                            )}
                        </p>
                    `
                    : ""
                }

                ${
                    resume.skills.technical
                    ? `
                        <p>
                            <strong>
                                Technical:
                            </strong>

                            ${escapeHtml(
                                resume.skills.technical
                            )}
                        </p>
                    `
                    : ""
                }

                ${
                    resume.skills.soft
                    ? `
                        <p>
                            <strong>
                                Soft Skills:
                            </strong>

                            ${escapeHtml(
                                resume.skills.soft
                            )}
                        </p>
                    `
                    : ""
                }

            </div>

        `;

    }


    /*----------------------------------------------
        PROJECTS
    ----------------------------------------------*/

    if (
        resume.projects.length > 0
    ) {

        html += `

            <div class="resume-section">

                <h2>
                    Projects
                </h2>

        `;


        resume.projects.forEach(item => {

            html += `

                <div class="resume-item">

                    ${
                        item.name
                        ? `
                            <strong>
                                ${escapeHtml(
                                    item.name
                                )}
                            </strong>
                        `
                        : ""
                    }

                    ${
                        item.technologies
                        ? `
                            <p>
                                <strong>
                                    Technologies:
                                </strong>

                                ${escapeHtml(
                                    item.technologies
                                )}
                            </p>
                        `
                        : ""
                    }

                    ${
                        item.description
                        ? `
                            <p>
                                ${escapeHtml(
                                    item.description
                                )}
                            </p>
                        `
                        : ""
                    }

                    ${
                        item.link
                        ? `
                            <p>
                                ${escapeHtml(
                                    item.link
                                )}
                            </p>
                        `
                        : ""
                    }

                </div>

            `;

        });


        html += `

            </div>

        `;

    }


    /*----------------------------------------------
        EXPERIENCE
    ----------------------------------------------*/

    if (
        resume.experience.length > 0
    ) {

        html += `

            <div class="resume-section">

                <h2>
                    Experience
                </h2>

        `;


        resume.experience.forEach(item => {

            html += `

                <div class="resume-item">

                    ${
                        item.role
                        ? `
                            <strong>
                                ${escapeHtml(
                                    item.role
                                )}
                            </strong>
                        `
                        : ""
                    }

                    ${
                        item.company
                        ? `
                            <p>

                                ${escapeHtml(
                                    item.company
                                )}

                                ${
                                    item.start ||
                                    item.end
                                    ? " | " +
                                      escapeHtml(
                                          item.start
                                      ) +
                                      (
                                          item.end
                                          ? " - " +
                                            escapeHtml(
                                                item.end
                                            )
                                          : ""
                                      )
                                    : ""
                                }

                            </p>
                        `
                        : ""
                    }

                    ${
                        item.description
                        ? `
                            <p>
                                ${escapeHtml(
                                    item.description
                                )}
                            </p>
                        `
                        : ""
                    }

                </div>

            `;

        });


        html += `

            </div>

        `;

    }


    /*----------------------------------------------
        CERTIFICATIONS
    ----------------------------------------------*/

    if (
        resume.certifications.length > 0
    ) {

        html += `

            <div class="resume-section">

                <h2>
                    Certifications
                </h2>

                <ul>

        `;


        resume.certifications.forEach(item => {

            html += `

                <li>

                    ${escapeHtml(
                        item.certificate
                    )}

                    ${
                        item.organization
                        ? " - " +
                          escapeHtml(
                              item.organization
                          )
                        : ""
                    }

                    ${
                        item.year
                        ? " (" +
                          escapeHtml(
                              item.year
                          ) +
                          ")"
                        : ""
                    }

                </li>

            `;

        });


        html += `

                </ul>

            </div>

        `;

    }


    /*----------------------------------------------
        ACHIEVEMENTS
    ----------------------------------------------*/

    if (
        resume.achievements.length > 0
    ) {

        html += `

            <div class="resume-section">

                <h2>
                    Achievements
                </h2>

                <ul>

        `;


        resume.achievements.forEach(item => {

            html += `

                <li>
                    ${escapeHtml(item)}
                </li>

            `;

        });


        html += `

                </ul>

            </div>

        `;

    }


    /* SHOW PREVIEW */

    preview.innerHTML =
        html;


    if (previewStatus) {

        previewStatus.textContent =
            "Generated";

    }


    preview.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

}


/*====================================================
    SAVE RESUME TO FIREBASE
====================================================*/

async function saveResume() {

    console.log(
        "Save Resume button clicked."
    );


    const resume =
        collectResumeData();


    /* VALIDATION */

    if (
        !resume.personal.fullName ||
        !resume.personal.email
    ) {

        alert(
            "Please enter your Full Name and Email before saving."
        );

        return;

    }


    /* SHOW SAVING MESSAGE */

    const saveButton =
        document.getElementById(
            "saveResume"
        );


    const originalText =
        saveButton
            ? saveButton.innerHTML
            : "Save Resume";


    if (saveButton) {

        saveButton.disabled =
            true;

        saveButton.innerHTML =
            "Saving...";

    }


    try {

        console.log(
            "Sending resume to Flask..."
        );


        const response =
            await window.nextHireAuthFetch(
                `${API_BASE}/save-resume`,
                {

                    method: "POST",

                    headers: {
                        "Content-Type":
                            "application/json"
                    },

                    body: JSON.stringify({

                        userId:
                            "demo-user",

                        resume:
                            resume

                    })

                }
            );


        let data = {};

        try {

            data =
                await response.json();

        } catch {

            data = {};

        }


        console.log(
            "Save Resume Response:",
            data
        );


        if (!response.ok) {

            throw new Error(
                data.error ||
                "Unable to save resume."
            );

        }


        alert(
            "✅ Resume saved successfully!"
        );


        console.log(
            "Resume ID:",
            data.resumeId
        );


    } catch (error) {

        console.error(
            "Save Resume Error:",
            error
        );


        if (
            error.name ===
            "TypeError"
        ) {

            alert(
                "❌ Cannot connect to Flask server. Make sure app.py is running."
            );

        } else {

            alert(
                "❌ " +
                (
                    error.message ||
                    "Unable to save resume."
                )
            );

        }


    } finally {

        if (saveButton) {

            saveButton.disabled =
                false;

            saveButton.innerHTML =
                originalText;

        }

    }

}


/*====================================================
    RESUME BUTTONS
====================================================*/


/* GENERATE PREVIEW */

const generateResumeBtn =
    document.getElementById(
        "generateResume"
    );


if (generateResumeBtn) {

    generateResumeBtn.addEventListener(
        "click",
        generateResumePreview
    );

}


/* SAVE RESUME */

const saveResumeBtn =
    document.getElementById(
        "saveResume"
    );


if (saveResumeBtn) {

    saveResumeBtn.addEventListener(
        "click",
        saveResume
    );

}


/*====================================================
    DYNAMIC RESUME ENTRY
====================================================*/

function addResumeEntry(
    containerId,
    className,
    html
) {

    const container =
        document.getElementById(
            containerId
        );


    if (!container) {

        console.error(
            "Container not found:",
            containerId
        );

        return;

    }


    const entry =
        document.createElement(
            "div"
        );


    entry.className =
        className;


    entry.innerHTML =
        html;


    container.appendChild(
        entry
    );

}


/*====================================================
    ADD EDUCATION
====================================================*/

const addEducationBtn =
    document.getElementById(
        "addEducation"
    );


if (addEducationBtn) {

    addEducationBtn.addEventListener(
        "click",
        () => {

            addResumeEntry(

                "educationContainer",

                "dynamic-entry education-entry",

                `

                <div class="form-grid">

                    <div class="form-group">

                        <label>
                            Degree
                        </label>

                        <input
                            class="education-degree"
                            type="text"
                            placeholder="B.E. Computer Engineering"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            College / University
                        </label>

                        <input
                            class="education-college"
                            type="text"
                            placeholder="College name"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            Graduation Year
                        </label>

                        <input
                            class="education-year"
                            type="text"
                            placeholder="2027"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            CGPA / Percentage
                        </label>

                        <input
                            class="education-score"
                            type="text"
                            placeholder="8.5 CGPA"
                        >

                    </div>

                </div>

                <button
                    type="button"
                    class="remove-entry"
                    onclick="this.parentElement.remove()"
                >
                    Remove
                </button>

                `

            );

        }
    );

}


/*====================================================
    ADD PROJECT
====================================================*/

const addProjectBtn =
    document.getElementById(
        "addProject"
    );


if (addProjectBtn) {

    addProjectBtn.addEventListener(
        "click",
        () => {

            addResumeEntry(

                "projectsContainer",

                "dynamic-entry project-entry",

                `

                <div class="form-grid">

                    <div class="form-group">

                        <label>
                            Project Name
                        </label>

                        <input
                            class="project-name"
                            type="text"
                            placeholder="Project Name"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            Technologies
                        </label>

                        <input
                            class="project-tech"
                            type="text"
                            placeholder="Python, Flask, Firebase"
                        >

                    </div>

                </div>


                <div class="form-group">

                    <label>
                        Description
                    </label>

                    <textarea
                        class="project-description"
                        rows="4"
                        placeholder="Describe your project..."
                    ></textarea>

                </div>


                <div class="form-group">

                    <label>
                        Project Link
                    </label>

                    <input
                        class="project-link"
                        type="text"
                        placeholder="GitHub / Live URL"
                    >

                </div>


                <button
                    type="button"
                    class="remove-entry"
                    onclick="this.parentElement.remove()"
                >
                    Remove
                </button>

                `

            );

        }
    );

}


/*====================================================
    ADD EXPERIENCE
====================================================*/

const addExperienceBtn =
    document.getElementById(
        "addExperience"
    );


if (addExperienceBtn) {

    addExperienceBtn.addEventListener(
        "click",
        () => {

            addResumeEntry(

                "experienceContainer",

                "dynamic-entry experience-entry",

                `

                <div class="form-grid">

                    <div class="form-group">

                        <label>
                            Company
                        </label>

                        <input
                            class="experience-company"
                            type="text"
                            placeholder="Company name"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            Role
                        </label>

                        <input
                            class="experience-role"
                            type="text"
                            placeholder="Software Intern"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            Start Date
                        </label>

                        <input
                            class="experience-start"
                            type="text"
                            placeholder="June 2025"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            End Date
                        </label>

                        <input
                            class="experience-end"
                            type="text"
                            placeholder="August 2025"
                        >

                    </div>

                </div>


                <div class="form-group">

                    <label>
                        Description
                    </label>

                    <textarea
                        class="experience-description"
                        rows="4"
                        placeholder="Describe your responsibilities..."
                    ></textarea>

                </div>


                <button
                    type="button"
                    class="remove-entry"
                    onclick="this.parentElement.remove()"
                >
                    Remove
                </button>

                `

            );

        }
    );

}


/*====================================================
    ADD CERTIFICATION
====================================================*/

const addCertificationBtn =
    document.getElementById(
        "addCertification"
    );


if (addCertificationBtn) {

    addCertificationBtn.addEventListener(
        "click",
        () => {

            addResumeEntry(

                "certificationsContainer",

                "dynamic-entry certification-entry",

                `

                <div class="form-grid">

                    <div class="form-group">

                        <label>
                            Certificate
                        </label>

                        <input
                            class="certificate-name"
                            type="text"
                            placeholder="Python Programming"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            Organization
                        </label>

                        <input
                            class="certificate-org"
                            type="text"
                            placeholder="Coursera"
                        >

                    </div>


                    <div class="form-group">

                        <label>
                            Year
                        </label>

                        <input
                            class="certificate-year"
                            type="text"
                            placeholder="2026"
                        >

                    </div>

                </div>


                <button
                    type="button"
                    class="remove-entry"
                    onclick="this.parentElement.remove()"
                >
                    Remove
                </button>

                `

            );

        }
    );

}


/*====================================================
    ADD ACHIEVEMENT
====================================================*/

const addAchievementBtn =
    document.getElementById(
        "addAchievement"
    );


if (addAchievementBtn) {

    addAchievementBtn.addEventListener(
        "click",
        () => {

            addResumeEntry(

                "achievementsContainer",

                "dynamic-entry achievement-entry",

                `

                <input
                    class="achievement"
                    type="text"
                    placeholder="Won first prize in coding competition"
                >

                <button
                    type="button"
                    class="remove-entry"
                    onclick="this.parentElement.remove()"
                >
                    Remove
                </button>

                `

            );

        }
    );

}


/*====================================================
    RESUME FORM
====================================================*/

const resumeForm =
    document.getElementById(
        "resumeForm"
    );


if (resumeForm) {

    resumeForm.addEventListener(
        "submit",
        function (event) {

            event.preventDefault();

        }
    );

}


/*====================================================
    PAGE FEATURE BUTTONS
====================================================*/

document
    .querySelectorAll(
        "[data-section]"
    )
    .forEach(button => {

        button.addEventListener(
            "click",
            () => {

                const sectionId =
                    button.dataset.section;


                const section =
                    document.getElementById(
                        sectionId
                    );


                if (section) {

                    section.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });

                }

            }
        );

    });


/*====================================================
    PAGE LOADER
====================================================*/

window.addEventListener(
    "load",
    function () {

        const loader =
            document.getElementById(
                "loader"
            );


        if (!loader) {
            return;
        }


        setTimeout(
            function () {

                loader.style.opacity =
                    "0";


                setTimeout(
                    function () {

                        loader.style.display =
                            "none";

                    },
                    400
                );

            },
            800
        );

    }
);


/*====================================================
    ATS CHECKER - STEP 1
====================================================*/


/*----------------------------------------------------
    ATS ELEMENTS
----------------------------------------------------*/

const atsResumeFile =
    document.getElementById(
        "atsResumeFile"
    );


const atsFileName =
    document.getElementById(
        "atsFileName"
    );


const atsUploadBox =
    document.getElementById(
        "atsUploadBox"
    );


const atsJobRole =
    document.getElementById(
        "atsJobRole"
    );


const analyzeATS =
    document.getElementById(
        "analyzeATS"
    );


const atsStatus =
    document.getElementById(
        "atsStatus"
    );


/*----------------------------------------------------
    ALLOWED FILE TYPES
----------------------------------------------------*/

const atsAllowedExtensions = [
    ".pdf",
    ".docx",
    ".txt"
];


/*----------------------------------------------------
    CHECK FILE TYPE
----------------------------------------------------*/

function isATSFileAllowed(file) {

    if (!file) {
        return false;
    }


    const fileName =
        file.name.toLowerCase();


    return atsAllowedExtensions.some(
        extension =>
            fileName.endsWith(extension)
    );

}


/*----------------------------------------------------
    SHOW ATS STATUS
----------------------------------------------------*/

function showATSStatus(
    message,
    type = "normal"
) {

    if (!atsStatus) {
        return;
    }


    atsStatus.textContent =
        message;


    if (type === "error") {

        atsStatus.style.color =
            "#c0392b";

    } else if (type === "success") {

        atsStatus.style.color =
            "#9a7625";

    } else {

        atsStatus.style.color =
            "#777f90";

    }

}


/*----------------------------------------------------
    FILE SELECTION
----------------------------------------------------*/

if (atsResumeFile) {

    atsResumeFile.addEventListener(
        "change",
        function () {

            const file =
                this.files &&
                this.files.length > 0
                    ? this.files[0]
                    : null;


            if (!file) {

                if (atsFileName) {

                    atsFileName.textContent =
                        "No file selected";

                }

                return;

            }


            if (!isATSFileAllowed(file)) {

                showATSStatus(
                    "Please upload a PDF, DOCX or TXT file.",
                    "error"
                );


                this.value = "";


                if (atsFileName) {

                    atsFileName.textContent =
                        "No file selected";

                }

                return;

            }


            if (atsFileName) {

                atsFileName.textContent =
                    "Selected: " +
                    file.name;

                atsFileName.style.color =
                    "#9a7625";

            }


            showATSStatus(
                "",
                "normal"
            );

        }
    );

}


/*----------------------------------------------------
    DRAG OVER
----------------------------------------------------*/

if (atsUploadBox) {

    atsUploadBox.addEventListener(
        "dragover",
        function (event) {

            event.preventDefault();

            atsUploadBox.classList.add(
                "dragover"
            );

        }
    );


    /*------------------------------------------------
        DRAG LEAVE
    ------------------------------------------------*/

    atsUploadBox.addEventListener(
        "dragleave",
        function () {

            atsUploadBox.classList.remove(
                "dragover"
            );

        }
    );


    /*------------------------------------------------
        DROP FILE
    ------------------------------------------------*/

    atsUploadBox.addEventListener(
        "drop",
        function (event) {

            event.preventDefault();

            atsUploadBox.classList.remove(
                "dragover"
            );


            const files =
                event.dataTransfer.files;


            if (
                !files ||
                files.length === 0
            ) {
                return;
            }


            const file =
                files[0];


            if (!isATSFileAllowed(file)) {

                showATSStatus(
                    "Please upload a PDF, DOCX or TXT file.",
                    "error"
                );

                return;

            }


            /*
                The browser allows the FileList
                to be assigned through DataTransfer.
            */

            try {

                const dataTransfer =
                    new DataTransfer();

                dataTransfer.items.add(file);

                atsResumeFile.files =
                    dataTransfer.files;

            } catch (error) {

                console.error(
                    "Unable to attach dropped file:",
                    error
                );

            }


            if (atsFileName) {

                atsFileName.textContent =
                    "Selected: " +
                    file.name;

                atsFileName.style.color =
                    "#9a7625";

            }


            showATSStatus(
                "",
                "normal"
            );

        }
    );

}


/*----------------------------------------------------
    ANALYZE ATS BUTTON
    STEP 1 ONLY
----------------------------------------------------*/

if (analyzeATS) {

    analyzeATS.addEventListener(
        "click",
        function () {

            const jobRole =
                atsJobRole
                    ? atsJobRole.value.trim()
                    : "";


            const file =
                atsResumeFile &&
                atsResumeFile.files &&
                atsResumeFile.files.length > 0
                    ? atsResumeFile.files[0]
                    : null;


            /* CHECK JOB ROLE */

            if (!jobRole) {

                showATSStatus(
                    "Please enter your target job role.",
                    "error"
                );


                if (atsJobRole) {

                    atsJobRole.focus();

                }


                return;

            }


            /* CHECK FILE */

            if (!file) {

                showATSStatus(
                    "Please upload your resume.",
                    "error"
                );


                return;

            }


            /* CHECK FILE TYPE */

            if (!isATSFileAllowed(file)) {

                showATSStatus(
                    "Please upload a PDF, DOCX or TXT file.",
                    "error"
                );


                return;

            }


            /*
                STEP 1:
                Only validate the UI.

                NVIDIA AI integration,
                PDF/DOCX text extraction,
                ATS scoring and Firebase
                saving will be added in later steps.
            */

            showATSStatus(
                "Resume selected successfully. ATS analysis will be connected next.",
                "success"
            );


            console.log(
                "ATS Step 1:",
                {
                    jobRole: jobRole,
                    fileName: file.name,
                    fileType: file.type
                }
            );

        }
    );

}


/*====================================================
    ATS SIDEBAR NAVIGATION
====================================================*/

document
    .querySelectorAll(
        'a[href="#atsChecker"]'
    )
    .forEach(link => {

        link.addEventListener(
            "click",
            function (event) {

                const atsSection =
                    document.getElementById(
                        "atsChecker"
                    );


                if (atsSection) {

                    event.preventDefault();


                    atsSection.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });


                    /*
                        Close mobile sidebar
                        after clicking ATS Checker.
                    */

                    if (sidebar) {

                        sidebar.classList.remove(
                            "active"
                        );

                    }

                }

            }
        );

    });


/*====================================================
    ATS FEATURE CARD NAVIGATION
====================================================*/

document
    .querySelectorAll(
        '[data-section="atsChecker"]'
    )
    .forEach(button => {

        button.addEventListener(
            "click",
            function () {

                const atsSection =
                    document.getElementById(
                        "atsChecker"
                    );


                if (atsSection) {

                    atsSection.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });

                }

            }
        );

    });

/*====================================================
    RESUME PDF DOWNLOAD
====================================================*/

async function downloadResumePDF() {
    const preview = document.getElementById("resumePreview");
    const button = document.getElementById("downloadResumePdf");
    if (!preview) return;

    const resume = collectResumeData();
    if (!resume.personal.fullName || !resume.personal.email) {
        alert("Please enter your Full Name and Email before downloading the PDF.");
        return;
    }

    if (!preview.querySelector(".resume-header")) generateResumePreview();
    if (!preview.querySelector(".resume-header")) return;
    if (typeof html2pdf === "undefined") {
        alert("PDF export library could not be loaded. Check your internet connection and try again.");
        return;
    }

    const original = button?.innerHTML || "Download PDF";
    if (button) { button.disabled = true; button.innerHTML = "Preparing PDF..."; }
    const safeName = (resume.personal.fullName || "NextHire_Resume")
        .replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "") || "NextHire_Resume";

    try {
        await html2pdf().set({
            margin: [10, 10, 10, 10],
            filename: `${safeName}_Resume.pdf`,
            image: {type: "jpeg", quality: 0.98},
            html2canvas: {scale: 2, useCORS: true, backgroundColor: "#ffffff"},
            jsPDF: {unit: "mm", format: "a4", orientation: "portrait"},
            pagebreak: {mode: ["css", "legacy"]}
        }).from(preview).save();
    } catch (error) {
        console.error("PDF download error:", error);
        alert("Unable to generate the PDF. Please try again.");
    } finally {
        if (button) { button.disabled = false; button.innerHTML = original; }
    }
}

document.getElementById("downloadResumePdf")?.addEventListener("click", downloadResumePDF);

    /* =========================================================
   NEXTHIRE AI - ATS CHECKER
========================================================= */

(function () {

    const atsFile =
        document.getElementById("atsResumeFile");

    const atsFileName =
        document.getElementById("atsFileName");

    const atsUploadBox =
        document.getElementById("atsUploadBox");

    const atsJobRole =
        document.getElementById("atsJobRole");

    const analyzeATS =
        document.getElementById("analyzeATS");

    const atsStatus =
        document.getElementById("atsStatus");

    const atsResults =
        document.getElementById("atsResults");

    const atsScore =
        document.getElementById("atsScore");

    const atsMatched =
        document.getElementById(
            "atsMatchedKeywords"
        );

    const atsMissing =
        document.getElementById(
            "atsMissingKeywords"
        );

    const atsStrengths =
        document.getElementById(
            "atsStrengths"
        );

    const atsSuggestions =
        document.getElementById(
            "atsSuggestions"
        );


    /* =====================================================
       CHECK ELEMENTS
    ===================================================== */

    if (
        !atsFile ||
        !analyzeATS
    ) {

        console.warn(
            "ATS Checker elements not found."
        );

        return;
    }


    /* =====================================================
       ALLOWED FILES
    ===================================================== */

    const allowedExtensions = [

        ".pdf",
        ".docx",
        ".txt"

    ];


    /* =====================================================
       CHECK FILE
    ===================================================== */

    function isValidATSFile(file) {

        if (!file) {

            return false;
        }


        const name =
            file.name.toLowerCase();


        return allowedExtensions.some(
            function (extension) {

                return name.endsWith(
                    extension
                );

            }
        );
    }


    /* =====================================================
       STATUS
    ===================================================== */

    function showATSStatus(
        message,
        error = false
    ) {

        if (!atsStatus) {

            return;
        }


        atsStatus.textContent =
            message;


        atsStatus.style.display =
            message
                ? "block"
                : "none";


        atsStatus.style.color =
            error
                ? "#b43c3c"
                : "#9a7625";
    }


    /* =====================================================
       FILE DISPLAY
    ===================================================== */

    function updateATSFile(file) {

        if (!file) {

            atsFileName.textContent =
                "No file selected";

            return;
        }


        if (!isValidATSFile(file)) {

            atsFileName.textContent =
                "Invalid file type";

            atsFileName.style.color =
                "#b43c3c";

            return false;
        }


        atsFileName.textContent =
            "Selected: " + file.name;


        atsFileName.style.color =
            "#9a7625";


        showATSStatus(
            ""
        );


        return true;
    }


    /* =====================================================
       FILE INPUT
    ===================================================== */

    atsFile.addEventListener(
        "change",
        function () {

            const file =
                this.files &&
                this.files[0];


            if (!file) {

                return;
            }


            updateATSFile(
                file
            );

        }
    );


    /* =====================================================
       DRAG OVER
    ===================================================== */

    if (atsUploadBox) {

        atsUploadBox.addEventListener(
            "dragover",
            function (event) {

                event.preventDefault();

                atsUploadBox.classList.add(
                    "dragover"
                );

            }
        );


        /* =================================================
           DRAG LEAVE
        ================================================= */

        atsUploadBox.addEventListener(
            "dragleave",
            function () {

                atsUploadBox.classList.remove(
                    "dragover"
                );

            }
        );


        /* =================================================
           DROP
        ================================================= */

        atsUploadBox.addEventListener(
            "drop",
            function (event) {

                event.preventDefault();


                atsUploadBox.classList.remove(
                    "dragover"
                );


                const file =
                    event.dataTransfer.files &&
                    event.dataTransfer.files[0];


                if (!file) {

                    return;
                }


                if (!isValidATSFile(file)) {

                    showATSStatus(
                        "Please upload a PDF, DOCX or TXT file.",
                        true
                    );

                    return;
                }


                try {

                    const dataTransfer =
                        new DataTransfer();


                    dataTransfer.items.add(
                        file
                    );


                    atsFile.files =
                        dataTransfer.files;

                }

                catch (error) {

                    console.warn(
                        "Could not set dropped file:",
                        error
                    );

                }


                updateATSFile(
                    file
                );

            }
        );

    }


    /* =====================================================
       RENDER LIST
    ===================================================== */

    function renderATSList(
        element,
        items,
        emptyMessage
    ) {

        if (!element) {

            return;
        }


        element.innerHTML =
            "";


        if (
            !Array.isArray(items) ||
            items.length === 0
        ) {

            const empty =
                document.createElement(
                    "div"
                );


            empty.className =
                "ats-empty";


            empty.textContent =
                emptyMessage;


            element.appendChild(
                empty
            );


            return;
        }


        items.forEach(
            function (item) {

                const row =
                    document.createElement(
                        "div"
                    );


                row.className =
                    "ats-list-item";


                row.textContent =
                    "✓ " + item;


                element.appendChild(
                    row
                );

            }
        );

    }


    /* =====================================================
       DISPLAY RESULTS
    ===================================================== */

    function displayATSResults(
        result
    ) {

        if (!atsResults) {

            return;
        }


        const score =
            Number(
                result.score || 0
            );


        atsScore.textContent =
            score + "%";


        renderATSList(

            atsMatched,

            result.matched_keywords,

            "No matching keywords found."

        );


        renderATSList(

            atsMissing,

            result.missing_keywords,

            "No major missing keywords identified."

        );


        renderATSList(

            atsStrengths,

            result.strengths,

            "No strengths listed."

        );


        renderATSList(

            atsSuggestions,

            result.suggestions,

            "No suggestions available."

        );


        atsResults.style.display =
            "block";


        atsResults.scrollIntoView({

            behavior: "smooth",

            block: "start"

        });

    }


    /* =====================================================
       ANALYZE ATS
    ===================================================== */

    analyzeATS.addEventListener(
        "click",
        async function () {

            const jobRole =
                atsJobRole.value.trim();


            const resumeFile =
                atsFile.files &&
                atsFile.files[0];


            /* ---------------------------------------------
               JOB ROLE
            --------------------------------------------- */

            if (!jobRole) {

                showATSStatus(

                    "Please enter your target job role.",

                    true

                );


                atsJobRole.focus();

                return;
            }


            /* ---------------------------------------------
               RESUME
            --------------------------------------------- */

            if (!resumeFile) {

                showATSStatus(

                    "Please upload your resume.",

                    true

                );

                return;
            }


            /* ---------------------------------------------
               FILE TYPE
            --------------------------------------------- */

            if (
                !isValidATSFile(
                    resumeFile
                )
            ) {

                showATSStatus(

                    "Please upload a PDF, DOCX or TXT file.",

                    true

                );

                return;
            }


            /* ---------------------------------------------
               BUTTON
            --------------------------------------------- */

            analyzeATS.disabled =
                true;


            const buttonText =
                analyzeATS.querySelector(
                    "span"
                );


            if (buttonText) {

                buttonText.textContent =
                    "Analyzing...";
            }


            showATSStatus(

                "Reading your resume and analyzing it with NextHire AI..."

            );


            /* ---------------------------------------------
               FORM DATA
            --------------------------------------------- */

            const formData =
                new FormData();


            formData.append(
                "resume",
                resumeFile
            );


            formData.append(
                "jobRole",
                jobRole
            );


            /* ---------------------------------------------
               SEND REQUEST
            --------------------------------------------- */

            try {

                const controller =
                    new AbortController();


                const timeout =
                    setTimeout(
                        function () {

                            controller.abort();

                        },
                        120000
                    );


                const response =
                    await window.nextHireAuthFetch(

                        `${API_BASE}/ats-analyze`,

                        {

                            method:
                                "POST",

                            body:
                                formData,

                            signal:
                                controller.signal

                        }

                    );


                clearTimeout(
                    timeout
                );


                /* -----------------------------------------
                   RESPONSE
                ----------------------------------------- */

                let data = {};


                try {

                    data =
                        await response.json();

                }

                catch (error) {

                    data = {};

                }


                /* -----------------------------------------
                   ERROR
                ----------------------------------------- */

                if (!response.ok) {

                    throw new Error(

                        data.error ||

                        "ATS analysis failed."

                    );

                }


                if (
                    !data.result
                ) {

                    throw new Error(

                        "No ATS result was returned."

                    );

                }


                /* -----------------------------------------
                   DISPLAY
                ----------------------------------------- */

                displayATSResults(
                    data.result
                );

                if (data.result && Number.isFinite(Number(data.result.score))) {
                    window.nextHireUpdateScore(
                        "resume",
                        Number(data.result.score)
                    );
                }


                showATSStatus(

                    "ATS analysis completed successfully."

                );


            }

            catch (error) {

                console.error(
                    "ATS Error:",
                    error
                );


                if (
                    error.name ===
                    "AbortError"
                ) {

                    showATSStatus(

                        "ATS analysis timed out. Please try again.",

                        true

                    );

                }

                else {

                    showATSStatus(

                        error.message ||

                        "Unable to connect to ATS server.",

                        true

                    );

                }

            }

            finally {

                analyzeATS.disabled =
                    false;


                if (buttonText) {

                    buttonText.textContent =
                        "Analyze Resume";
                }

            }

        }
    );


})();



/*====================================================
    PROGRAMMING NOTES - C / C++ / JAVA
====================================================*/

(function initProgrammingNotes() {

    const NOTES_API_BASE = API_BASE;

    const notesTopics = document.getElementById("notesTopics");
    const notesNoteTitle = document.getElementById("notesNoteTitle");
    const notesNoteStatus = document.getElementById("notesNoteStatus");
    const notesNoteContent = document.getElementById("notesNoteContent");
    const notesTopicHeading = document.getElementById("notesTopicHeading");
    const notesMainTitle = document.getElementById("notesMainTitle");

    if (!notesTopics) return;

    let currentLanguage = "c";

    const languageNames = {
        c: "C",
        cpp: "C++",
        java: "Java"
    };

    function escapeHTML(value) {
        return String(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function markdownToHTML(markdown) {
        let text = String(markdown || "");
        const codeBlocks = [];

        text = text.replace(/```(?:[a-zA-Z0-9_+#.-]+)?\s*\n([\s\S]*?)```/g, function(_, code) {
            const index = codeBlocks.length;
            codeBlocks.push(`<pre><code>${escapeHTML(code.trim())}</code></pre>`);
            return `@@CODEBLOCK${index}@@`;
        });

        text = escapeHTML(text);

        text = text.replace(/^###### (.*)$/gm, "<h6>$1</h6>");
        text = text.replace(/^##### (.*)$/gm, "<h5>$1</h5>");
        text = text.replace(/^#### (.*)$/gm, "<h4>$1</h4>");
        text = text.replace(/^### (.*)$/gm, "<h3>$1</h3>");
        text = text.replace(/^## (.*)$/gm, "<h2>$1</h2>");
        text = text.replace(/^# (.*)$/gm, "<h1>$1</h1>");

        text = text.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
        text = text.replace(/`([^`]+)`/g, "<code>$1</code>");

        text = text.replace(/^\s*[-*] (.*)$/gm, "<li>$1</li>");
        text = text.replace(/(<li>.*<\/li>\n?)+/g, match => `<ul>${match}</ul>`);

        text = text.replace(/\n{2,}/g, "</p><p>");
        text = text.replace(/\n/g, "<br>");

        text = `<p>${text}</p>`;
        text = text.replace(/<p>\s*<\/p>/g, "");

        codeBlocks.forEach((block, index) => {
            text = text.replace(`@@CODEBLOCK${index}@@`, block);
        });

        return text;
    }

    async function loadTopics() {

        notesTopics.innerHTML = `<div class="c-loading">Loading ${languageNames[currentLanguage]} topics...</div>`;

        try {

            const response = await fetch(
                `${NOTES_API_BASE}/notes/${currentLanguage}/topics`
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "Unable to load topics.");
            }

            notesTopics.innerHTML = "";

            data.topics.forEach((topic, index) => {

                const button = document.createElement("button");

                button.type = "button";
                button.className = "c-topic-btn";
                button.dataset.filename = topic.filename;

                button.innerHTML = `
                    <span class="c-topic-number">
                        ${String(index + 1).padStart(2, "0")}
                    </span>
                    <span class="c-topic-name">
                        ${escapeHTML(topic.title)}
                    </span>
                    <span class="c-topic-arrow">→</span>
                `;

                button.addEventListener(
                    "click",
                    () => loadNote(
                        topic.filename,
                        topic.title,
                        button
                    )
                );

                notesTopics.appendChild(button);

            });

            const first =
                notesTopics.querySelector(".c-topic-btn");

            if (first) first.click();

        } catch (error) {

            console.error(
                "Notes Error:",
                error
            );

            notesTopics.innerHTML = `
                <div class="c-error">
                    <strong>Unable to load notes.</strong>
                    <span>
                        ${escapeHTML(error.message)}
                    </span>
                </div>
            `;
        }
    }

    async function loadNote(
        filename,
        title,
        button
    ) {

        document
            .querySelectorAll(
                "#notesTopics .c-topic-btn"
            )
            .forEach(
                item =>
                    item.classList.remove("active")
            );

        if (button) {
            button.classList.add("active");
        }

        notesNoteTitle.textContent = title;
        notesNoteStatus.textContent = "Loading...";

        notesNoteContent.classList.remove(
            "note-topic-pop"
        );

        notesNoteContent.innerHTML = `
            <div class="c-loading-note">
                Loading ${escapeHTML(title)}...
            </div>
        `;

        try {

            const response = await fetch(
                `${NOTES_API_BASE}/notes/${currentLanguage}/note/${encodeURIComponent(filename)}`
            );

            const data =
                await response.json();

            if (!response.ok) {
                throw new Error(
                    data.error ||
                    "Unable to load this note."
                );
            }

            notesNoteContent.innerHTML =
                markdownToHTML(data.content);

            notesNoteStatus.textContent =
                "Loaded";

            void notesNoteContent.offsetWidth;

            notesNoteContent.classList.add(
                "note-topic-pop"
            );

        } catch (error) {

            console.error(
                "Note Error:",
                error
            );

            notesNoteStatus.textContent =
                "Error";

            notesNoteContent.innerHTML = `
                <div class="c-error">
                    <strong>
                        Unable to load this note.
                    </strong>
                    <span>
                        ${escapeHTML(error.message)}
                    </span>
                </div>
            `;
        }
    }

    document
        .querySelectorAll(
            "[data-notes-language]"
        )
        .forEach(tab => {

            tab.addEventListener(
                "click",
                () => {

                    document
                        .querySelectorAll(
                            "[data-notes-language]"
                        )
                        .forEach(
                            t =>
                                t.classList.remove(
                                    "active"
                                )
                        );

                    tab.classList.add("active");

                    currentLanguage =
                        tab.dataset.notesLanguage;

                    const name =
                        languageNames[
                            currentLanguage
                        ];

                    notesTopicHeading.textContent =
                        `${name} Topics`;

                    notesMainTitle.textContent =
                        `${name} Programming Notes`;

                    notesNoteTitle.textContent =
                        "Select a topic";

                    notesNoteStatus.textContent =
                        "Ready";

                    notesNoteContent.innerHTML = `
                        <div class="c-empty-state">
                            <div class="c-empty-icon">📖</div>
                            <h4>
                                ${name} notes will appear here
                            </h4>
                            <p>
                                Choose a topic from the left.
                            </p>
                        </div>
                    `;

                    loadTopics();

                }
            );

        });

    loadTopics();

})();


/*====================================================
    CODING PRACTICE - C / C++ / JAVA
====================================================*/

(function initCodingPractice() {

    const QUESTIONS_API_BASE = API_BASE;

    const questionBox =
        document.getElementById(
            "codingQuestion"
        );

    const optionsBox =
        document.getElementById(
            "codingOptions"
        );

    const difficultyLabel =
        document.getElementById(
            "codingDifficultyLabel"
        );

    const questionCount =
        document.getElementById(
            "codingQuestionCount"
        );

    const progressLabel =
        document.getElementById(
            "codingProgressLabel"
        );

    const feedback =
        document.getElementById(
            "codingFeedback"
        );

    const checkButton =
        document.getElementById(
            "checkCodingAnswer"
        );

    const nextButton =
        document.getElementById(
            "nextCodingQuestion"
        );

    if (!questionBox) return;

    let language = "c";
    let difficulty = "easy";
    let questions = [];
    let index = 0;
    let score = 0;
    let checked = false;

    // Stable per-browser id so the backend can avoid repeating recently
    // seen questions for this "user" across sessions.
    const answered = {
        c: {easy:new Set(), medium:new Set(), hard:new Set()},
        cpp: {easy:new Set(), medium:new Set(), hard:new Set()},
        java: {easy:new Set(), medium:new Set(), hard:new Set()}
    };

    const languageNames = {
        c: "C",
        cpp: "C++",
        java: "Java"
    };

    function escape(value) {
        return String(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    async function loadQuestions() {

        questionBox.innerHTML =
            `<p class="coding-loading">Loading ${languageNames[language]} questions...</p>`;

        optionsBox.innerHTML = "";
        feedback.textContent = "";

        try {

            const params = new URLSearchParams({
                language: language,
                difficulty: difficulty
            });

            const response = await window.nextHireAuthFetch(
                `${QUESTIONS_API_BASE}/coding-practice/session?${params.toString()}`
            );

            const data =
                await response.json();

            if (!response.ok) {
                throw new Error(
                    data.error ||
                    "Unable to load questions."
                );
            }

            questions = data.questions || [];

            index = 0;
            score = 0;
            checked = false;

            renderQuestion();

        } catch (error) {

            questionBox.innerHTML = `
                <div class="coding-error">
                    <strong>
                        Unable to load questions.
                    </strong>
                    <span>
                        ${escape(error.message)}
                    </span>
                </div>
            `;
        }
    }

    function renderQuestion() {

        if (!questions.length) {
            questionBox.innerHTML =
                "<h3>No questions found.</h3>";
            optionsBox.innerHTML = "";
            return;
        }

        const item =
            questions[index];

        checked = false;

        difficultyLabel.textContent =
            `${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} Level`;

        questionCount.textContent =
            `${languageNames[language]} Questions`;

        progressLabel.textContent =
            `Question ${index + 1} of ${questions.length}`;

        questionBox.innerHTML = `
            <div class="coding-question-top">
                <span class="coding-q-number">
                    Q${index + 1}
                </span>
                <span class="coding-q-topic">
                    ${escape(item.topic)}
                </span>
            </div>

            <h3>
                ${escape(item.question)}
            </h3>
        `;

        optionsBox.innerHTML =
            item.options.map(
                (option, optionIndex) => `
                    <label class="coding-answer-option">
                        <input
                            type="radio"
                            name="codingAnswer"
                            value="${optionIndex}"
                        >
                        <span>
                            ${escape(option)}
                        </span>
                    </label>
                `
            ).join("");

        feedback.textContent = "";
        nextButton.textContent =
            index === questions.length - 1
                ? "Finish →"
                : "Next →";
    }

    async function recordCodingAttempt(item, correct) {
        try {
            await window.nextHireAuthFetch(`${API_BASE}/coding-practice/attempt`, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    questionId: item.id,
                    questionTitle: item.question,
                    language,
                    difficulty,
                    correct
                })
            });
            loadDashboardProgress();
        } catch (error) {
            console.error("Coding attempt save error:", error);
        }
    }

    async function checkAnswer() {
        if (checked) return;
        const selected = document.querySelector('input[name="codingAnswer"]:checked');
        if (!selected) {
            feedback.textContent = "Please select an answer first.";
            feedback.className = "coding-feedback neutral";
            return;
        }

        const item = questions[index];
        const selectedIndex = Number(selected.value);
        checked = true;
        answered[language][difficulty].add(item.id);
        const correct = item.options[selectedIndex] === item.answer;

        document.querySelectorAll(".coding-answer-option").forEach((option, optionIndex) => {
            option.classList.remove("correct", "wrong");
            const correctIndex = item.options.indexOf(item.answer);
            if (optionIndex === correctIndex) option.classList.add("correct");
            if (optionIndex === selectedIndex && selectedIndex !== correctIndex) option.classList.add("wrong");
        });

        if (correct) {
            score++;
            feedback.innerHTML = `✓ Correct! ${escape(item.explanation)}`;
            feedback.className = "coding-feedback correct";
        } else {
            feedback.innerHTML = `✗ Incorrect. Correct answer: <strong>${escape(item.answer)}</strong><br>${escape(item.explanation)}`;
            feedback.className = "coding-feedback wrong";
        }

        await recordCodingAttempt(item, correct);
    }

    function nextQuestion() {

        if (!checked) {

            feedback.textContent =
                "Check your answer before moving to the next question.";

            feedback.className =
                "coding-feedback neutral";

            return;
        }

        if (
            index ===
            questions.length - 1
        ) {

            const percentage =
                Math.round(
                    (score /
                        questions.length) *
                    100
                );

            window.nextHireUpdateScore(
                "coding",
                percentage,
                {attempts: questions.length}
            );

            questionBox.innerHTML = `
                <div class="coding-complete">
                    <div class="coding-complete-icon">🎉</div>
                    <h3>
                        ${languageNames[language]}
                        ${difficulty.toUpperCase()}
                        Complete
                    </h3>
                    <div class="coding-final-score">
                        ${score} / ${questions.length}
                    </div>
                    <p>
                        Accuracy: ${percentage}%
                    </p>
                </div>
            `;

            optionsBox.innerHTML = "";
            feedback.textContent = "";
            nextButton.textContent = "Restart";

            return;
        }

        index++;
        renderQuestion();
    }

    document
        .querySelectorAll(
            ".language-tab[data-language]"
        )
        .forEach(tab => {

            tab.addEventListener(
                "click",
                () => {

                    document
                        .querySelectorAll(
                            ".language-tab[data-language]"
                        )
                        .forEach(
                            t =>
                                t.classList.remove(
                                    "active"
                                )
                        );

                    tab.classList.add("active");

                    language =
                        tab.dataset.language;

                    loadQuestions();
                }
            );

        });

    document
        .querySelectorAll(
            ".difficulty-tab"
        )
        .forEach(tab => {

            tab.addEventListener(
                "click",
                () => {

                    document
                        .querySelectorAll(
                            ".difficulty-tab"
                        )
                        .forEach(
                            t =>
                                t.classList.remove(
                                    "active"
                                )
                        );

                    tab.classList.add("active");

                    difficulty =
                        tab.dataset.difficulty;

                    loadQuestions();
                }
            );

        });

    checkButton.addEventListener(
        "click",
        checkAnswer
    );

    nextButton.addEventListener(
        "click",
        () => {

            if (
                nextButton.textContent ===
                "Restart"
            ) {
                loadQuestions();
                return;
            }

            nextQuestion();

        }
    );

    if (window.nextHireCurrentUser) {
        loadQuestions();
    } else {
        document.addEventListener(
            "nexthire-authenticated",
            () => loadQuestions(),
            {once: true}
        );
    }

})();

/*====================================================
    MOCK INTERVIEW - AI ANSWER + SCORING
====================================================*/

(function initMockInterview() {
    const MOCK_API_BASE = API_BASE;
    const difficultyTabs = document.getElementById("mockDifficultyTabs");
    const startBtn = document.getElementById("startMockInterview");
    const introBox = document.getElementById("mockIntro");
    const sessionCard = document.getElementById("mockSessionCard");
    const summaryCard = document.getElementById("mockSummaryCard");
    if (!startBtn || !sessionCard) return;

    const topicBadge = document.getElementById("mockTopicBadge");
    const algoBadge = document.getElementById("mockAlgoBadge");
    const progressLabel = document.getElementById("mockProgressLabel");
    const progressFill = document.getElementById("mockProgressFill");
    const questionText = document.getElementById("mockQuestionText");
    const hintBtn = document.getElementById("mockHintBtn");
    const hintBox = document.getElementById("mockHintBox");
    const answerBox = document.getElementById("mockAnswerBox");
    const candidateAnswer = document.getElementById("mockCandidateAnswer");
    const submitAnswerBtn = document.getElementById("mockSubmitAnswer");
    const submitStatus = document.getElementById("mockSubmitStatus");
    const prevBtn = document.getElementById("mockPrevBtn");
    const nextBtn = document.getElementById("mockNextBtn");
    const summaryGood = document.getElementById("mockSummaryGood");
    const summaryReview = document.getElementById("mockSummaryReview");
    const summaryTopics = document.getElementById("mockSummaryTopics");
    const summaryTopicsList = document.getElementById("mockSummaryTopicsList");
    const restartBtn = document.getElementById("mockRestartBtn");

    let difficulty = "easy";
    let questions = [];
    let index = 0;
    let evaluations = {};
    let sessionId = "";

    function escapeText(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function setSubmitState(loading, message = "") {
        if (submitAnswerBtn) {
            submitAnswerBtn.disabled = loading;
            submitAnswerBtn.textContent = loading ? "Evaluating..." : "Submit Answer";
        }
        if (submitStatus) submitStatus.textContent = message;
    }

    if (difficultyTabs) {
        difficultyTabs.addEventListener("click", event => {
            const tab = event.target.closest("[data-mock-difficulty]");
            if (!tab) return;
            difficultyTabs.querySelectorAll(".difficulty-tab").forEach(el => el.classList.remove("active"));
            tab.classList.add("active");
            difficulty = tab.dataset.mockDifficulty;
        });
    }

    async function startInterview() {
        startBtn.disabled = true;
        startBtn.textContent = "Loading...";
        try {
            const params = new URLSearchParams({difficulty});
            const response = await window.nextHireAuthFetch(`${MOCK_API_BASE}/mock-interview/session?${params.toString()}`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Unable to start the mock interview.");
            questions = data.questions || [];
            if (!questions.length) throw new Error("No questions available right now.");
            index = 0;
            evaluations = {};
            sessionId = (crypto.randomUUID ? crypto.randomUUID() : `session-${Date.now()}`);
            introBox.hidden = true;
            summaryCard.hidden = true;
            sessionCard.hidden = false;
            renderQuestion();
        } catch (error) {
            alert(error.message || "Unable to start the mock interview. Please try again.");
        } finally {
            startBtn.disabled = false;
            startBtn.textContent = "Start Mock Interview";
        }
    }

    function renderQuestion() {
        const item = questions[index];
        if (!item) return;
        topicBadge.textContent = item.topic || "General";
        algoBadge.textContent = item.algorithm || item.topic || "";
        progressLabel.textContent = `Question ${index + 1} of ${questions.length}`;
        progressFill.style.width = `${Math.round(((index + 1) / questions.length) * 100)}%`;
        questionText.textContent = item.question || "";
        hintBox.hidden = true;
        hintBox.textContent = "";
        hintBtn.textContent = "💡 Show Hint";

        const saved = evaluations[item.id];
        candidateAnswer.value = saved?.answer || "";
        answerBox.hidden = !saved;
        answerBox.innerHTML = saved ? renderEvaluation(saved.evaluation) : "";
        setSubmitState(false, saved ? "Answer already evaluated." : "");
        prevBtn.disabled = index === 0;
        nextBtn.textContent = index === questions.length - 1 ? "Finish →" : "Next →";
        nextBtn.disabled = !saved;
    }

    function renderEvaluation(evaluation) {
        const score = Number(evaluation?.score || 0);
        const strengths = Array.isArray(evaluation?.strengths) ? evaluation.strengths : [];
        const improvements = Array.isArray(evaluation?.areas_to_improve) ? evaluation.areas_to_improve : [];
        return `
            <div class="feedback-score"><span>AI Score</span><strong>${score}/10</strong></div>
            <div class="feedback-columns">
                <div><h4>Strengths</h4><ul>${strengths.map(x => `<li>${escapeText(x)}</li>`).join("") || "<li>Keep building your answer.</li>"}</ul></div>
                <div><h4>Areas to Improve</h4><ul>${improvements.map(x => `<li>${escapeText(x)}</li>`).join("") || "<li>No major issue identified.</li>"}</ul></div>
            </div>
            <div class="ideal-answer"><h4>Ideal Answer</h4><p>${escapeText(evaluation?.ideal_answer || "")}</p></div>
        `;
    }

    if (hintBtn) {
        hintBtn.addEventListener("click", () => {
            const item = questions[index];
            if (!item) return;
            hintBox.hidden = !hintBox.hidden;
            hintBox.textContent = hintBox.hidden ? "" : (item.hint || "No hint available for this question.");
            hintBtn.textContent = hintBox.hidden ? "💡 Show Hint" : "💡 Hide Hint";
        });
    }

    if (submitAnswerBtn) {
        submitAnswerBtn.addEventListener("click", async () => {
            const item = questions[index];
            const answer = candidateAnswer.value.trim();
            if (!item || !answer) {
                submitStatus.textContent = "Write an answer before submitting.";
                return;
            }
            setSubmitState(true, "AI is evaluating your answer...");
            try {
                const response = await window.nextHireAuthFetch(`${MOCK_API_BASE}/mock-interview/evaluate`, {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({
                        questionId: item.id,
                        question: item.question,
                        answer,
                        expectedAnswer: item.answer || "",
                        explanation: item.explanation || "",
                        difficulty,
                        sessionId
                    })
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "AI evaluation failed.");
                evaluations[item.id] = {answer, evaluation: data.evaluation};
                answerBox.innerHTML = renderEvaluation(data.evaluation);
                answerBox.hidden = false;
                nextBtn.disabled = false;
                setSubmitState(false, "Saved to your interview history.");
                loadDashboardProgress();
            } catch (error) {
                setSubmitState(false, error.message || "Unable to evaluate answer.");
            }
        });
    }

    function showSummary() {
        sessionCard.hidden = true;
        summaryCard.hidden = false;
        const scores = Object.values(evaluations).map(x => Number(x.evaluation?.score || 0));
        const goodCount = scores.filter(score => score >= 7).length;
        const reviewCount = scores.filter(score => score < 7).length;
        const topics = [...new Set(questions.map(q => q.topic).filter(Boolean))];
        const average = scores.length ? Math.round((scores.reduce((a,b) => a+b, 0) / scores.length) * 10) : 0;
        window.nextHireUpdateScore("interview", average);
        summaryGood.textContent = goodCount;
        summaryReview.textContent = reviewCount;
        summaryTopics.textContent = topics.length;
        summaryTopicsList.textContent = topics.join(" • ");
        loadDashboardProgress();
        loadDashboardLeaderboard();
    }

    prevBtn?.addEventListener("click", () => {
        if (index > 0) { index -= 1; renderQuestion(); }
    });

    nextBtn?.addEventListener("click", () => {
        if (!evaluations[questions[index]?.id]) return;
        if (index < questions.length - 1) {
            index += 1;
            renderQuestion();
        } else {
            showSummary();
        }
    });

    restartBtn?.addEventListener("click", () => {
        summaryCard.hidden = true;
        introBox.hidden = false;
    });

    startBtn.addEventListener("click", startInterview);
})();

/*====================================================
    PERSISTENT APP LAYOUT / VIEW NAVIGATION
====================================================*/

(function initSectionNavigation() {
    const contentSections = [
        "scoreCards", "banner", "featureCards", "codingPractice", "mockInterview",
        "notesSection", "resumeBuilder", "atsChecker", "charts", "leaderboard"
    ];
    const dashboardSections = new Set(["scoreCards", "banner", "featureCards", "charts", "leaderboard"]);

    function showView(view) {
        contentSections.forEach(id => {
            const section = document.getElementById(id);
            if (!section) return;
            section.hidden = view === "dashboard" ? !dashboardSections.has(id) : id !== view;
        });

        document.querySelectorAll(".menu li[data-section]").forEach(item => {
            const target = item.dataset.section;
            const active = view === "dashboard" ? target === "dashboard" : target === view;
            item.classList.toggle("active", active);
        });

        document.querySelector(".sidebar")?.classList.remove("active");
        window.scrollTo({top: 0, behavior: "smooth"});

        if (view === "charts") loadDashboardProgress();
        if (view === "leaderboard") loadDashboardLeaderboard();
        if (view === "resumeBuilder") document.getElementById("resumeBuilder")?.scrollIntoView({block:"start"});
    }

    window.nextHireShowView = showView;

    document.querySelectorAll("[data-section]").forEach(element => {
        element.addEventListener("click", event => {
            const target = element.dataset.section;
            if (!target) return;
            if (element.tagName === "BUTTON" || element.closest(".menu") || element.classList.contains("feature-card")) {
                event.preventDefault();
                event.stopPropagation();
                if (target === "leaderboardSection") {
                    openLeaderboard();
                } else {
                    showView(target);
                }
            }
        });
    });

    // Dashboard is the default view after authentication.
    document.addEventListener("nexthire-authenticated", () => showView("dashboard"));
})();

/*====================================================
    AI CHATBOT POPUP NAVIGATION
====================================================*/

(function initChatbotPopup() {
    const assistant = document.getElementById("assistant");
    const closeChatbot = document.getElementById("closeChatbot");

    function openChatbotPanel() {
        if (!assistant) return;
        assistant.classList.add("chatbot-open");
        assistant.setAttribute("aria-hidden", "false");
        document.body.classList.add("chatbot-open-body");
        const input = assistant.querySelector(".chat-input input");
        setTimeout(() => input && input.focus(), 150);
    }

    function closeChatbotPanel() {
        if (!assistant) return;
        assistant.classList.remove("chatbot-open");
        assistant.setAttribute("aria-hidden", "true");
        document.body.classList.remove("chatbot-open-body");
        document.querySelectorAll(".menu li").forEach(item => item.classList.remove("active"));
    }

    document.querySelectorAll('[data-action="openChatbot"]').forEach(button => {
        button.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();
            openChatbotPanel();
            button.classList.add("active");
        });
    });

    if (closeChatbot) closeChatbot.addEventListener("click", closeChatbotPanel);

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeChatbotPanel();
    });

    if (assistant) {
        assistant.setAttribute("aria-hidden", "true");
        assistant.classList.remove("chatbot-open");
    }
})();

console.log("NextHire AI - C Coding Practice, Notes and navigation initialized.");
