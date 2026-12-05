import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  where,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

// FIREBASE
const firebaseConfig = {
  apiKey: "AIzaSyC5P2XeN7YHj9jCbvXAXws1L9Jg2b_hgIM",
  authDomain: "linkme-242a4.firebaseapp.com",
  projectId: "linkme-242a4",
  storageBucket: "linkme-242a4.firebasestorage.app",
  messagingSenderId: "812625419625",
  appId: "1:812625419625:web:d224bb37c894949d8b31f8",
  measurementId: "G-KYN7BVSPV4"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// CLOUDINARY
const CLOUD_NAME = "vrgpf6co";
const UPLOAD_PRESET = "LOSTITEMS";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_DESCRIPTION = 500;
const BASE_TITLE = document.title;

// HELPERS
const $ = id => document.getElementById(id);

function readJSON(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[c]);
}

function initial(name) {
  return (String(name || "?").trim()[0] || "?").toUpperCase();
}

function formatDate(value) {
  if (!value) return "";
  const d = new Date(`${value}T00:00`);
  return isNaN(d) ? value : d.toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric"
  });
}

function formatTime(d) {
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatRelative(ts) {
  const d = ts?.toDate?.();
  if (!d) return "";
  return d.toDateString() === new Date().toDateString()
    ? formatTime(d)
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function dayLabel(d) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function todayISO() {
  return new Date().toLocaleDateString("en-CA");
}

function showModal(id) {
  $(id).classList.add("show");
}

function hideModal(id) {
  $(id).classList.remove("show");
}

let toastTimer = null;
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

// STATE
let user = null;
let username = localStorage.getItem("lf_username") || "";
let listings = [];
let conversations = [];
let currentType = "Lost";
let currentFilter = "All";
let savedOnly = false;
let savedIds = new Set(readJSON("lf_saved", []));
let readMap = readJSON("lf_read", {});
let editingId = null;
let currentPhotoURL = "";
let pendingChatPhoto = null;
let activeConversation = null;
let stopChatListener = null;
let stopInboxListener = null;
let handledHash = false;

// NAME
function openNameModal() {
  $("username").value = username;
  $("cancelName").hidden = !username;
  showModal("nameModal");
  $("username").focus();
}

function checkName() {
  if (!username) openNameModal();
  else $("userDisplay").textContent = username;
}

$("changeName").onclick = openNameModal;
$("cancelName").onclick = () => hideModal("nameModal");

$("continueBtn").onclick = () => {
  const name = $("username").value.trim();
  if (!name) return toast("Please enter your name.");

  const wasSet = Boolean(username);
  username = name;
  localStorage.setItem("lf_username", name);
  $("userDisplay").textContent = name;
  hideModal("nameModal");
  toast(wasSet ? "Name updated" : `Welcome, ${name}!`);
};

$("username").addEventListener("keydown", e => {
  if (e.key === "Enter") $("continueBtn").click();
});

$("nameModal").addEventListener("click", e => {
  if (e.target === $("nameModal") && username) hideModal("nameModal");
});

// ESCAPE + BACKDROP
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if ($("nameModal").classList.contains("show")) {
    if (username) hideModal("nameModal");
    return;
  }
  closePost();
  closeMessenger();
});

$("postModal").addEventListener("click", e => {
  if (e.target === $("postModal")) closePost();
});

$("messageModal").addEventListener("click", e => {
  if (e.target === $("messageModal")) closeMessenger();
});

// AUTH
onAuthStateChanged(auth, currentUser => {
  if (!currentUser) return;
  const firstLogin = !user;
  user = currentUser;
  if (!firstLogin) return;

  checkName();
  listenListings();
  listenInbox();
});

signInAnonymously(auth).catch(error => {
  console.error(error);
  toast("Sign-in failed. Please refresh the page.");
});

// POST / EDIT FORM
function setFormType(type) {
  currentType = type;
  document.querySelectorAll("[data-form-type]").forEach(btn => {
    const on = btn.dataset.formType === type;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-checked", String(on));
  });
  $("postTitle").textContent = editingId ? "Edit listing" : `Post a ${type} item`;
}

document.querySelectorAll("[data-form-type]").forEach(btn => {
  btn.onclick = () => setFormType(btn.dataset.formType);
});

function setPhotoPreview(src) {
  $("photoPreview").src = src || "";
  $("photoPreviewWrap").hidden = !src;
}

function updateDescCount() {
  $("descCount").textContent = `${$("description").value.length} / ${MAX_DESCRIPTION}`;
}

$("description").addEventListener("input", updateDescCount);

$("photo").onchange = () => {
  const file = $("photo").files[0];
  if (!file) return setPhotoPreview(currentPhotoURL);

  if (!file.type.startsWith("image/") || file.size > MAX_PHOTO_BYTES) {
    $("photo").value = "";
    return toast("Please choose an image smaller than 5 MB.");
  }
  setPhotoPreview(URL.createObjectURL(file));
};

function resetPostForm() {
  $("postForm").reset();
  editingId = null;
  currentPhotoURL = "";
  setPhotoPreview("");
  updateDescCount();
  $("publishBtn").textContent = "Publish listing";
  setFormType(currentType);
}

function openPost(type) {
  currentType = type;
  resetPostForm();
  setFormType(type);
  showModal("postModal");
  $("itemName").focus();
}

function openEdit(id) {
  const item = listings.find(x => x.id === id);
  if (!item || item.ownerUid !== user?.uid) {
    return toast("You can only edit your own listings.");
  }

  resetPostForm();
  editingId = id;
  currentPhotoURL = item.photo || "";

  $("itemName").value = item.name || "";
  $("category").value = item.category || "";
  $("location").value = item.location || "";
  $("date").value = item.date || "";
  $("description").value = item.description || "";
  updateDescCount();
  setPhotoPreview(currentPhotoURL);
  setFormType(item.type);
  $("publishBtn").textContent = "Save changes";
  showModal("postModal");
}

function closePost() {
  if (!$("postModal").classList.contains("show")) return;
  hideModal("postModal");
  resetPostForm();
}

$("lostBtn").onclick = () => openPost("Lost");
$("foundBtn").onclick = () => openPost("Found");
$("foundBtnBottom").onclick = () => openPost("Found");
$("closePost").onclick = closePost;

// CLOUDINARY UPLOAD (listings and chat photos)
async function uploadPhoto(file) {
  if (!file) return "";

  if (!file.type.startsWith("image/") || file.size > MAX_PHOTO_BYTES) {
    throw new Error("Please choose an image smaller than 5 MB.");
  }

  const data = new FormData();
  data.append("file", file);
  data.append("upload_preset", UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
    { method: "POST", body: data }
  );

  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error?.message || "Image upload failed.");
  }
  return result.secure_url;
}

// CREATE / UPDATE LISTING
$("postForm").onsubmit = async e => {
  e.preventDefault();

  if (!user || !username) return toast("Still setting up. Try again in a moment.");

  const date = $("date").value;
  if (date > todayISO()) return toast("The date can't be in the future.");

  const button = $("publishBtn");
  button.disabled = true;
  button.textContent = editingId ? "Saving..." : "Publishing...";

  try {
    const newPhoto = await uploadPhoto($("photo").files[0]);

    const fields = {
      type: currentType,
      name: $("itemName").value.trim(),
      category: $("category").value,
      location: $("location").value.trim(),
      date,
      description: $("description").value.trim()
    };

    if (editingId) {
      const item = listings.find(x => x.id === editingId);
      if (!item || item.ownerUid !== user.uid) {
        throw new Error("You can only edit your own listings.");
      }

      await updateDoc(doc(db, "listings", editingId), {
        ...fields,
        photo: newPhoto || currentPhotoURL,
        updatedAt: serverTimestamp()
      });
      toast("Listing updated");
    } else {
      await addDoc(collection(db, "listings"), {
        ...fields,
        photo: newPhoto,
        ownerName: username,
        ownerUid: user.uid,
        returned: false,
        createdAt: serverTimestamp()
      });
      toast("Your listing has been published!");
    }

    hideModal("postModal");
    resetPostForm();
  } catch (error) {
    console.error(error);
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = editingId ? "Save changes" : "Publish listing";
  }
};

// LIVE LISTINGS
function listenListings() {
  const q = query(collection(db, "listings"), orderBy("createdAt", "desc"));

  onSnapshot(q, snapshot => {
    listings = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    renderListings();
  }, error => {
    console.error(error);
    $("listingGrid").innerHTML =
      `<div class="empty-state"><strong>Couldn't load listings</strong>${escapeHTML(error.message)}</div>`;
  });
}

function cardHTML(item) {
  const isOwner = item.ownerUid === user?.uid;
  const saved = savedIds.has(item.id);
  const id = escapeHTML(item.id);
  const status = escapeHTML(String(item.type || "").toLowerCase());

  const primary = isOwner
    ? (item.returned ? "" :
        `<button class="secondary" data-action="return" data-id="${id}" type="button">Mark returned</button>`)
    : `<button data-action="message" data-id="${id}" type="button">Message poster</button>`;

  const ownerTools = isOwner ? `
      <button data-action="edit" data-id="${id}" type="button">Edit</button>
      <button class="danger" data-action="delete" data-id="${id}" type="button">Delete</button>` : "";

  return `
    <article class="item-card" data-card="${id}">
      <div class="item-media">
        ${item.photo
          ? `<img src="${escapeHTML(item.photo)}" alt="Photo of ${escapeHTML(item.name)}" loading="lazy">`
          : `<div class="item-placeholder">No photo</div>`}
        <span class="status ${status}">${escapeHTML(item.type)}</span>
        <button class="save-btn ${saved ? "on" : ""}" data-action="save" data-id="${id}" type="button"
          aria-pressed="${saved}" aria-label="${saved ? "Remove from saved" : "Save listing"}">
          ${saved ? "★" : "☆"}
        </button>
      </div>

      <div class="item-body">
        <h3>${escapeHTML(item.name)}</h3>
        <p class="item-desc">${escapeHTML(item.description)}</p>

        <dl class="item-meta">
          <div><dt>Category</dt><dd>${escapeHTML(item.category)}</dd></div>
          <div><dt>Location</dt><dd>${escapeHTML(item.location)}</dd></div>
          <div><dt>Date</dt><dd>${escapeHTML(formatDate(item.date))}</dd></div>
          <div><dt>Posted by</dt><dd>${escapeHTML(item.ownerName)}${isOwner ? " (you)" : ""}</dd></div>
        </dl>

        <div class="card-actions">${primary}</div>
        <div class="card-tools">
          <button data-action="share" data-id="${id}" type="button">Share</button>
          ${ownerTools}
        </div>
      </div>
    </article>
  `;
}

function renderStats() {
  const active = listings.filter(x => !x.returned);
  $("statActive").textContent = active.length;
  $("statLost").textContent = active.filter(x => x.type === "Lost").length;
  $("statFound").textContent = active.filter(x => x.type === "Found").length;
  $("statReturned").textContent = listings.length - active.length;
}

function renderListings() {
  renderStats();

  const search = $("search").value.trim().toLowerCase();
  const category = $("categoryFilter").value;
  const sort = $("sortSelect").value;

  let items = listings.filter(item =>
    !item.returned &&
    (currentFilter === "All" || item.type === currentFilter) &&
    (category === "All" || item.category === category) &&
    (!savedOnly || savedIds.has(item.id)) &&
    [item.name, item.location, item.description, item.category]
      .join(" ").toLowerCase().includes(search)
  );

  if (sort === "oldest") items = [...items].reverse();
  if (sort === "item-date") {
    items = [...items].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  $("resultCount").textContent =
    `${items.length} ${items.length === 1 ? "listing" : "listings"}`;

  if (!items.length) {
    const hint = savedOnly && !savedIds.size
      ? "You haven't saved any listings yet."
      : "Try a different search, or be the first to post.";
    $("listingGrid").innerHTML = `
      <div class="empty-state">
        <strong>No matching listings</strong>
        ${hint}
      </div>`;
  } else {
    $("listingGrid").innerHTML = items.map(cardHTML).join("");
  }

  if (!handledHash && listings.length) {
    handledHash = true;
    focusHashItem();
  }
}

// Deep link: /#item=ID
function focusHashItem() {
  const match = location.hash.match(/^#item=([\w-]+)$/);
  if (!match) return;

  const el = document.querySelector(`[data-card="${match[1]}"]`);
  if (!el) return toast("That listing is no longer available.");

  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("highlight");
  setTimeout(() => el.classList.remove("highlight"), 2200);
}

$("listingGrid").addEventListener("click", e => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;

  const id = btn.dataset.id;
  switch (btn.dataset.action) {
    case "message": return startConversation(id);
    case "return":  return markReturned(id);
    case "edit":    return openEdit(id);
    case "delete":  return deleteListing(id);
    case "share":   return shareListing(id);
    case "save":    return toggleSaved(id);
  }
});

// FILTERS
function setFilter(value) {
  currentFilter = value;
  document.querySelectorAll(".filter").forEach(btn => {
    const on = btn.dataset.filter === value;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  renderListings();
}

document.querySelectorAll(".filter").forEach(btn => {
  btn.onclick = () => setFilter(btn.dataset.filter);
});

$("search").oninput = renderListings;
$("categoryFilter").onchange = renderListings;
$("sortSelect").onchange = renderListings;

$("savedOnly").onclick = () => {
  savedOnly = !savedOnly;
  $("savedOnly").classList.toggle("active", savedOnly);
  $("savedOnly").setAttribute("aria-pressed", String(savedOnly));
  renderListings();
};

$("resetFilters").onclick = () => {
  $("search").value = "";
  $("categoryFilter").value = "All";
  $("sortSelect").value = "newest";
  savedOnly = false;
  $("savedOnly").classList.remove("active");
  $("savedOnly").setAttribute("aria-pressed", "false");
  setFilter("All");
};

// SAVE + SHARE
function toggleSaved(id) {
  if (savedIds.has(id)) {
    savedIds.delete(id);
    toast("Removed from saved");
  } else {
    savedIds.add(id);
    toast("Saved for later");
  }
  localStorage.setItem("lf_saved", JSON.stringify([...savedIds]));
  renderListings();
}

async function shareListing(id) {
  const item = listings.find(x => x.id === id);
  if (!item) return;

  const url = `${location.origin}${location.pathname}#item=${id}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: item.name, text: `Lost & Found: ${item.name}`, url });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }

  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied to clipboard");
  } catch {
    toast(url);
  }
}

// OWNER ACTIONS
async function markReturned(id) {
  const item = listings.find(x => x.id === id);
  if (!item || item.ownerUid !== user?.uid) {
    return toast("Only the listing owner can do this.");
  }
  if (!confirm("Mark this item as returned? It will be hidden from the board.")) return;

  try {
    await updateDoc(doc(db, "listings", id), {
      returned: true,
      returnedAt: serverTimestamp()
    });
    toast("Marked as returned. Thank you!");
  } catch (error) {
    console.error(error);
    toast(error.message);
  }
}

async function deleteListing(id) {
  const item = listings.find(x => x.id === id);
  if (!item || item.ownerUid !== user?.uid) {
    return toast("Only the listing owner can do this.");
  }
  if (!confirm(`Delete "${item.name}"? This can't be undone.`)) return;

  try {
    await deleteDoc(doc(db, "listings", id));
    savedIds.delete(id);
    localStorage.setItem("lf_saved", JSON.stringify([...savedIds]));
    toast("Listing deleted");
  } catch (error) {
    console.error(error);
    toast(error.message);
  }
}

// START CONVERSATION
async function startConversation(listingId) {
  if (!user || !username) return toast("Please set your name first.");

  const item = listings.find(x => x.id === listingId);
  if (!item) return toast("Listing not found.");
  if (item.ownerUid === user.uid) return toast("This is your own listing.");
  if (item.returned) return toast("This item has already been returned.");

  const participants = [user.uid, item.ownerUid].sort();
  const conversationId = `${listingId}_${participants[0]}_${participants[1]}`;

  try {
    const ref = doc(db, "conversations", conversationId);
    const existing = await getDoc(ref);

    if (!existing.exists()) {
      await setDoc(ref, {
        listingId,
        listingName: item.name,
        participants,
        names: {
          [user.uid]: username,
          [item.ownerUid]: item.ownerName
        },
        lastMessage: "",
        lastSenderUid: null,
        lastMessageAt: null,
        updatedAt: serverTimestamp()
      });
    }

    openChat(conversationId, {
      title: item.name,
      personName: item.ownerName
    });
  } catch (error) {
    console.error(error);
    toast("Could not start conversation: " + error.message);
  }
}

// INBOX
function listenInbox() {
  stopInboxListener?.();

  const q = query(
    collection(db, "conversations"),
    where("participants", "array-contains", user.uid)
  );

  stopInboxListener = onSnapshot(q, snapshot => {
    conversations = snapshot.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) =>
        (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));

    if (activeConversation) markRead(activeConversation);
    renderInbox();
  }, console.error);
}

function isUnread(c) {
  if (!user || !c.lastMessageAt || !c.lastSenderUid || c.lastSenderUid === user.uid) {
    return false;
  }
  return c.lastMessageAt.toMillis() > (readMap[c.id] || 0);
}

function markRead(id) {
  const c = conversations.find(x => x.id === id);
  readMap[id] = c?.lastMessageAt?.toMillis?.() ?? Date.now();
  localStorage.setItem("lf_read", JSON.stringify(readMap));
  updateUnreadBadge();
}

function updateUnreadBadge() {
  const count = conversations.filter(isUnread).length;
  const badge = $("unreadBadge");
  badge.textContent = count > 9 ? "9+" : count;
  badge.hidden = count === 0;
  document.title = count ? `(${count}) ${BASE_TITLE}` : BASE_TITLE;
}

function renderInbox() {
  const list = $("conversationList");

  if (!conversations.length) {
    list.innerHTML = `<p class="list-empty">No messages yet. Message a poster to start a conversation.</p>`;
  } else {
    list.innerHTML = conversations.map(c => {
      const otherUid = c.participants.find(p => p !== user?.uid);
      const otherName = c.names?.[otherUid] || "Community member";
      const unread = isUnread(c);
      const youPrefix = c.lastSenderUid === user?.uid ? "You: " : "";

      return `
        <div class="conversation ${unread ? "unread" : ""}" data-chat="${escapeHTML(c.id)}"
             role="button" tabindex="0">
          <div class="conversation-avatar">${escapeHTML(initial(otherName))}</div>
          <div class="conversation-content">
            <div class="conversation-top">
              <strong>${escapeHTML(otherName)}</strong>
              <span class="conversation-time">${escapeHTML(formatRelative(c.updatedAt))}</span>
            </div>
            <div class="conversation-item">${escapeHTML(c.listingName || "Item")}</div>
            <div class="conversation-preview">
              ${escapeHTML(youPrefix + (c.lastMessage || "Start a conversation"))}
            </div>
          </div>
          ${unread ? `<span class="unread-dot" aria-label="Unread"></span>` : ""}
        </div>
      `;
    }).join("");
  }

  if (activeConversation) markRead(activeConversation);
  updateUnreadBadge();
}

function openConversationFromInbox(id) {
  const c = conversations.find(x => x.id === id);
  if (!c) return;

  const otherUid = c.participants.find(p => p !== user.uid);
  openChat(c.id, {
    title: c.listingName || "Item",
    personName: c.names?.[otherUid] || "Community member"
  });
}

$("conversationList").addEventListener("click", e => {
  const row = e.target.closest("[data-chat]");
  if (row) openConversationFromInbox(row.dataset.chat);
});

$("conversationList").addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  const row = e.target.closest("[data-chat]");
  if (row) openConversationFromInbox(row.dataset.chat);
});

// CHAT
function openChat(id, { title, personName }) {
  activeConversation = id;

  $("messageTitle").textContent = title;
  $("chatPersonName").textContent = personName;
  $("chatItemName").textContent = `Regarding: ${title}`;
  $("chatAvatar").textContent = initial(personName);

  $("conversationList").hidden = true;
  $("chatArea").hidden = false;
  showModal("messageModal");
  markRead(id);

  stopChatListener?.();

  const q = query(
    collection(db, "conversations", id, "messages"),
    orderBy("createdAt", "asc")
  );

  stopChatListener = onSnapshot(q, snapshot => {
    renderMessages(snapshot.docs.map(d => d.data()));
  }, console.error);

  $("messageInput").focus();
}

function renderMessages(messages) {
  const box = $("chatMessages");

  if (!messages.length) {
    box.innerHTML = `<p class="chat-empty">No messages yet. Say hello 👋</p>`;
    return;
  }

  let lastDay = "";
  box.innerHTML = messages.map(m => {
    const d = m.createdAt?.toDate?.() ?? new Date();
    const day = d.toDateString();
    const divider = day !== lastDay
      ? `<div class="chat-day">${escapeHTML(dayLabel(d))}</div>`
      : "";
    lastDay = day;
    return divider + messageHTML(m, d);
  }).join("");

  box.scrollTop = box.scrollHeight;
}

function messageHTML(m, d) {
  const mine = m.senderUid === user?.uid;

  const photo = m.photo
    ? `<a href="${escapeHTML(m.photo)}" target="_blank" rel="noopener" class="msg-photo-link">
         <img class="msg-photo" src="${escapeHTML(m.photo)}" alt="Photo sent in chat" loading="lazy">
       </a>`
    : "";

  const text = m.text ? `<p class="msg-text">${escapeHTML(m.text)}</p>` : "";

  return `
    <div class="chat-message ${mine ? "mine" : ""}">
      ${mine ? "" : `<span class="msg-name">${escapeHTML(m.senderName)}</span>`}
      ${photo}
      ${text}
      <span class="msg-time">${escapeHTML(formatTime(d))}</span>
    </div>
  `;
}

// CHAT PHOTO PICKER
function setChatPreview(file) {
  const wrap = $("chatPreview");
  if (!file) {
    pendingChatPhoto = null;
    $("chatPhoto").value = "";
    $("chatPreviewImg").src = "";
    wrap.hidden = true;
    return;
  }
  pendingChatPhoto = file;
  $("chatPreviewImg").src = URL.createObjectURL(file);
  wrap.hidden = false;
}

$("chatPhoto").onchange = () => {
  const file = $("chatPhoto").files[0];
  if (!file) return setChatPreview(null);

  if (!file.type.startsWith("image/") || file.size > MAX_PHOTO_BYTES) {
    setChatPreview(null);
    return toast("Please choose an image smaller than 5 MB.");
  }
  setChatPreview(file);
};

$("chatPreviewClear").onclick = () => setChatPreview(null);

// SEND MESSAGE (text, photo, or both)
$("messageForm").onsubmit = async e => {
  e.preventDefault();

  const input = $("messageInput");
  const text = input.value.trim();
  const file = pendingChatPhoto;
  if ((!text && !file) || !activeConversation) return;

  const convId = activeConversation;
  const button = $("messageForm").querySelector("button[type='submit']");
  button.disabled = true;
  button.textContent = file ? "Sending..." : "Send ↑";

  try {
    const ref = doc(db, "conversations", convId);
    const conversation = await getDoc(ref);

    if (!conversation.exists() ||
        !conversation.data().participants.includes(user.uid)) {
      throw new Error("You cannot send messages in this conversation.");
    }

    const photo = file ? await uploadPhoto(file) : "";

    await addDoc(collection(db, "conversations", convId, "messages"), {
      text,
      photo,
      senderUid: user.uid,
      senderName: username,
      createdAt: serverTimestamp()
    });

    await updateDoc(ref, {
      lastMessage: text ? text.slice(0, 100) : "📷 Photo",
      lastSenderUid: user.uid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    input.value = "";
    setChatPreview(null);
  } catch (error) {
    console.error(error);
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Send ↑";
    input.focus();
  }
};

// MESSENGER NAVIGATION
function closeChatView() {
  stopChatListener?.();
  stopChatListener = null;
  activeConversation = null;
  setChatPreview(null);
  $("messageTitle").textContent = "Inbox";
  $("chatArea").hidden = true;
  $("conversationList").hidden = false;
  renderInbox();
}

function closeMessenger() {
  if (!$("messageModal").classList.contains("show")) return;
  closeChatView();
  hideModal("messageModal");
}

$("inboxBtn").onclick = () => {
  closeChatView();
  showModal("messageModal");
};

$("backInbox").onclick = closeChatView;
$("closeMessages").onclick = closeMessenger;