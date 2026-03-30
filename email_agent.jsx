import { useState, useMemo, useRef, useCallback } from "react";

// ─── Email Generator ────────────────────────────────────────────────────────
function generateEmail(contact, profile) {
  return {
    subject: `Application for ${profile.role} Role – ${profile.name}`,
    body: `Dear ${contact.name},

I hope this message finds you well. I am writing to express my strong interest in exploring ${profile.role} opportunities at ${contact.company}.

${profile.emailBody}

I have attached my resume for your review. I would be grateful if you could consider my profile for any current or upcoming openings at ${contact.company}, or forward it to the relevant hiring team.

Thank you sincerely for your time and consideration.

Warm regards,
${profile.name}
${profile.phone}
${profile.email}${profile.linkedin ? "\n" + profile.linkedin : ""}`
  };
}

// ─── API Call ────────────────────────────────────────────────────────────────
async function sendEmailViaClaude(contact, profile) {
  const { subject, body } = generateEmail(contact, profile);
  const prompt = `Send an email using Gmail with the following details:

To: ${contact.email}
Subject: ${subject}
Body:
${body}

Attachment: Please attach a file called "${profile.resumeFileName}" with this base64 PDF data: ${profile.resumeB64}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);

  let response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1024,
        mcp_servers: [{ type: "url", url: "https://gmail.mcp.claude.com/mcp", name: "gmail" }],
        messages: [{ role: "user", content: prompt }]
      })
    });
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === "AbortError") throw new Error("Request timed out after 90s");
    throw new Error("Network error: " + err.message);
  }
  clearTimeout(timeout);

  if (!response.ok) {
    let msg = "HTTP " + response.status;
    try { const e = await response.json(); msg = e.error?.message || msg; } catch {}
    throw new Error(msg);
  }

  const data = await response.json();
  console.log("API response:", JSON.stringify(data.content));

  const textBlocks = data.content.filter(b => b.type === "text");
  const resultText = textBlocks.map(b => b.text).join(" ").toLowerCase();
  const failPhrases = ["unable to", "cannot send", "failed to", "i don't have", "i can't", "error sending"];
  if (failPhrases.some(p => resultText.includes(p))) {
    throw new Error(textBlocks.map(b => b.text).join(" ").slice(0, 150));
  }
  const successPhrases = ["sent", "delivered", "email has been", "message has been", "successfully"];
  if (!successPhrases.some(p => resultText.includes(p)) && !data.content.some(b => b.type === "mcp_tool_result")) {
    throw new Error("No confirmation: " + textBlocks.map(b => b.text).join(" ").slice(0, 100));
  }
  return textBlocks.map(b => b.text).join(" ");
}

// ─── Setup Screen ────────────────────────────────────────────────────────────
function SetupScreen({ onDone }) {
  const [form, setForm] = useState({
    name: "", email: "", phone: "", linkedin: "",
    role: "HR Business Partner",
    emailBody: "",
    resumeB64: "", resumeFileName: ""
  });
  const [resumeError, setResumeError] = useState("");
  const [contactsRaw, setContactsRaw] = useState(null);
  const [contactsError, setContactsError] = useState("");
  const [parsedContacts, setParsedContacts] = useState(null);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleResume = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.name.endsWith(".pdf")) { setResumeError("Please upload a PDF file."); return; }
    setResumeError("");
    const reader = new FileReader();
    reader.onload = () => {
      set("resumeB64", reader.result.split(",")[1]);
      set("resumeFileName", file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleContacts = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    if (!["xlsx", "csv"].includes(ext)) { setContactsError("Please upload an .xlsx or .csv file."); return; }
    setContactsError("");

    if (ext === "csv") {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const lines = ev.target.result.trim().split("\n");
        const headers = lines[0].split(",").map(h => h.trim().toLowerCase().replace(/"/g, ""));
        const nameIdx = headers.findIndex(h => h.includes("name"));
        const emailIdx = headers.findIndex(h => h.includes("email"));
        const titleIdx = headers.findIndex(h => h.includes("title") || h.includes("designation"));
        const companyIdx = headers.findIndex(h => h.includes("company") || h.includes("organization"));
        const contacts = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(",").map(c => c.trim().replace(/"/g, ""));
          const email = emailIdx >= 0 ? cols[emailIdx] : "";
          if (email && email.includes("@")) {
            contacts.push({
              sno: i,
              name: nameIdx >= 0 ? cols[nameIdx] : "There",
              email,
              title: titleIdx >= 0 ? cols[titleIdx] : "",
              company: companyIdx >= 0 ? cols[companyIdx] : ""
            });
          }
        }
        setParsedContacts(contacts);
        setContactsRaw(file.name);
      };
      reader.readAsText(file);
    } else {
      // XLSX — read as ArrayBuffer, parse with SheetJS
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const { read, utils } = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
          const wb = read(ev.target.result, { type: "array" });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = utils.sheet_to_json(ws, { defval: "" });
          const contacts = rows.map((row, i) => {
            const keys = Object.keys(row).map(k => k.toLowerCase());
            const get = (terms) => {
              const key = Object.keys(row).find(k => terms.some(t => k.toLowerCase().includes(t)));
              return key ? String(row[key]).trim() : "";
            };
            const email = get(["email"]);
            if (!email || !email.includes("@")) return null;
            return {
              sno: i + 1,
              name: get(["name"]) || "There",
              email,
              title: get(["title", "designation", "position"]),
              company: get(["company", "organization", "employer"])
            };
          }).filter(Boolean);
          setParsedContacts(contacts);
          setContactsRaw(file.name);
        } catch (err) {
          setContactsError("Could not parse XLSX: " + err.message);
        }
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const isValid = form.name && form.email && form.emailBody && form.resumeB64 && parsedContacts?.length > 0;

  const inputStyle = {
    width: "100%", background: "#0f172a", border: "1px solid #334155",
    borderRadius: "6px", padding: "8px 12px", color: "#e2e8f0",
    fontSize: "13px", boxSizing: "border-box"
  };

  return (
    <div style={{ fontFamily: "system-ui,sans-serif", background: "#0f172a", color: "#e2e8f0", minHeight: "100vh", padding: "24px", boxSizing: "border-box", maxWidth: "680px", margin: "0 auto" }}>
      <div style={{ background: "linear-gradient(135deg,#1e3a5f,#1e40af)", borderRadius: "12px", padding: "24px", marginBottom: "24px", textAlign: "center" }}>
        <div style={{ fontSize: "40px", marginBottom: "8px" }}>✉️</div>
        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "#fff" }}>Cold Email Agent Setup</h1>
        <p style={{ margin: "8px 0 0", color: "#93c5fd", fontSize: "13px" }}>Fill in your details once — then send to hundreds of contacts automatically</p>
      </div>

      {/* Your Info */}
      <div style={{ background: "#1e293b", borderRadius: "10px", padding: "20px", marginBottom: "16px" }}>
        <h2 style={{ margin: "0 0 16px", fontSize: "15px", color: "#93c5fd" }}>👤 Your Details</h2>
        {[
          ["Full Name", "name", "text", "e.g. Anjali Pandey"],
          ["Your Email", "email", "email", "e.g. you@gmail.com"],
          ["Phone Number", "phone", "text", "e.g. +91 9876543210"],
          ["LinkedIn URL (optional)", "linkedin", "text", "e.g. linkedin.com/in/yourprofile"],
          ["Role You're Applying For", "role", "text", "e.g. HR Business Partner"],
        ].map(([label, key, type, placeholder]) => (
          <div key={key} style={{ marginBottom: "12px" }}>
            <label style={{ fontSize: "12px", color: "#94a3b8", display: "block", marginBottom: "4px" }}>{label}</label>
            <input type={type} placeholder={placeholder} value={form[key]}
              onChange={e => set(key, e.target.value)} style={inputStyle} />
          </div>
        ))}
      </div>

      {/* Email Body */}
      <div style={{ background: "#1e293b", borderRadius: "10px", padding: "20px", marginBottom: "16px" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: "15px", color: "#93c5fd" }}>✍️ Your Email Introduction</h2>
        <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>Write 2–3 sentences about yourself — your experience, skills, and what you're looking for. This goes in the middle of the email.</p>
        <textarea rows={5} placeholder="e.g. I am an HR Business Partner with 3+ years of experience in talent acquisition, employee lifecycle management, and workforce planning..."
          value={form.emailBody} onChange={e => set("emailBody", e.target.value)}
          style={{ ...inputStyle, resize: "vertical", lineHeight: "1.6" }} />
      </div>

      {/* Resume Upload */}
      <div style={{ background: "#1e293b", borderRadius: "10px", padding: "20px", marginBottom: "16px" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: "15px", color: "#93c5fd" }}>📎 Upload Your Resume (PDF)</h2>
        <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>This will be attached to every email automatically.</p>
        <input type="file" accept=".pdf" onChange={handleResume}
          style={{ ...inputStyle, padding: "6px", cursor: "pointer" }} />
        {resumeError && <p style={{ color: "#f87171", fontSize: "12px", margin: "6px 0 0" }}>{resumeError}</p>}
        {form.resumeB64 && <p style={{ color: "#4ade80", fontSize: "12px", margin: "6px 0 0" }}>✓ {form.resumeFileName} loaded</p>}
      </div>

      {/* Contacts Upload */}
      <div style={{ background: "#1e293b", borderRadius: "10px", padding: "20px", marginBottom: "24px" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: "15px", color: "#93c5fd" }}>📋 Upload Contacts (.xlsx or .csv)</h2>
        <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>Your spreadsheet should have columns: Name, Email, Title, Company.</p>
        <input type="file" accept=".xlsx,.csv" onChange={handleContacts}
          style={{ ...inputStyle, padding: "6px", cursor: "pointer" }} />
        {contactsError && <p style={{ color: "#f87171", fontSize: "12px", margin: "6px 0 0" }}>{contactsError}</p>}
        {parsedContacts && <p style={{ color: "#4ade80", fontSize: "12px", margin: "6px 0 0" }}>✓ {parsedContacts.length.toLocaleString()} contacts loaded from {contactsRaw}</p>}
      </div>

      <button onClick={() => isValid && onDone(form, parsedContacts)} disabled={!isValid}
        style={{ width: "100%", background: isValid ? "linear-gradient(135deg,#2563eb,#7c3aed)" : "#334155", border: "none", borderRadius: "10px", padding: "16px", color: "#fff", fontWeight: 700, fontSize: "16px", cursor: isValid ? "pointer" : "not-allowed" }}>
        {isValid ? "🚀 Continue to Email Agent →" : "Fill all required fields to continue"}
      </button>
    </div>
  );
}

// ─── Main Agent ──────────────────────────────────────────────────────────────
function AgentScreen({ contacts, profile, onReset }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(new Set());
  const [statuses, setStatuses] = useState({});
  const [isSending, setIsSending] = useState(false);
  const [page, setPage] = useState(1);
  const [previewContact, setPreviewContact] = useState(null);
  const [log, setLog] = useState([]);
  const [batchSize, setBatchSize] = useState(10);
  const [delaySec, setDelaySec] = useState(3);
  const stopRef = useRef(false);
  const PER_PAGE = 20;

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    if (!q) return contacts;
    return contacts.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.company.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q)
    );
  }, [search, contacts]);

  const totalPages = Math.ceil(filtered.length / PER_PAGE);
  const paginated = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const toggleSelect = (email) => setSelected(prev => {
    const n = new Set(prev); n.has(email) ? n.delete(email) : n.add(email); return n;
  });

  const addLog = (msg, type = "info") =>
    setLog(prev => [{ time: new Date().toLocaleTimeString(), msg, type }, ...prev].slice(0, 300));

  const statusColor = (e) => ({ sent: "#22c55e", failed: "#ef4444", sending: "#f59e0b" }[statuses[e]] || "transparent");
  const statusIcon = (e) => ({ sent: "✓", failed: "✗", sending: "⟳" }[statuses[e]] || "");

  const testConnection = async () => {
    addLog("Testing Gmail MCP connection...", "info");
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 30000);
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514", max_tokens: 512,
          mcp_servers: [{ type: "url", url: "https://gmail.mcp.claude.com/mcp", name: "gmail" }],
          messages: [{ role: "user", content: "List my 2 most recent Gmail inbox emails (just subject lines)." }]
        })
      });
      clearTimeout(t);
      const data = await response.json();
      if (!response.ok) { addLog("Failed: " + (data.error?.message || response.status), "error"); return; }
      const textBlocks = data.content.filter(b => b.type === "text");
      const hasMcp = data.content.some(b => b.type === "mcp_tool_result" || b.type === "mcp_tool_use");
      addLog("✓ Gmail connected! MCP active: " + hasMcp + ". " + textBlocks.map(b => b.text).join(" ").slice(0, 150), "success");
    } catch (e) { addLog("Test failed: " + e.message, "error"); }
  };

  const startSending = async () => {
    const toSend = contacts.filter(c => selected.has(c.email) && statuses[c.email] !== "sent");
    if (!toSend.length) { addLog("Nothing to send.", "warn"); return; }
    setIsSending(true); stopRef.current = false;
    addLog(`Starting: ${toSend.length} emails · batch=${batchSize} · delay=${delaySec}s`, "info");
    let sent = 0, failed = 0;
    for (let i = 0; i < toSend.length; i += batchSize) {
      if (stopRef.current) { addLog("Stopped.", "warn"); break; }
      for (const c of toSend.slice(i, i + batchSize)) {
        if (stopRef.current) break;
        setStatuses(p => ({ ...p, [c.email]: "sending" }));
        addLog(`Sending → ${c.name} (${c.company})`, "info");
        try {
          await sendEmailViaClaude(c, profile);
          setStatuses(p => ({ ...p, [c.email]: "sent" }));
          addLog(`✓ Sent to ${c.name} <${c.email}>`, "success");
          sent++;
        } catch (err) {
          setStatuses(p => ({ ...p, [c.email]: "failed" }));
          addLog(`✗ Failed: ${c.name} — ${err.message}`, "error");
          failed++;
        }
        await new Promise(r => setTimeout(r, delaySec * 1000));
      }
      if (i + batchSize < toSend.length && !stopRef.current) {
        addLog("Batch done. 5s pause...", "info");
        await new Promise(r => setTimeout(r, 5000));
      }
    }
    addLog(`Done! ✓ ${sent}  ✗ ${failed}`, "info");
    setIsSending(false);
  };

  const sentCount = Object.values(statuses).filter(s => s === "sent").length;
  const failedCount = Object.values(statuses).filter(s => s === "failed").length;
  const preview = previewContact ? generateEmail(previewContact, profile) : null;

  const btnStyle = (disabled) => ({
    background: "#334155", border: "none", borderRadius: "6px", padding: "8px 12px",
    color: "#e2e8f0", cursor: disabled ? "not-allowed" : "pointer", fontSize: "12px", opacity: disabled ? 0.4 : 1
  });

  return (
    <div style={{ fontFamily: "system-ui,sans-serif", background: "#0f172a", color: "#e2e8f0", minHeight: "100vh", padding: "16px", boxSizing: "border-box" }}>
      {/* Header */}
      <div style={{ background: "linear-gradient(135deg,#1e3a5f,#1e40af)", borderRadius: "12px", padding: "20px", marginBottom: "16px", display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
        <div style={{ fontSize: "36px" }}>✉️</div>
        <div>
          <h1 style={{ margin: 0, fontSize: "21px", fontWeight: 700, color: "#fff" }}>Cold Email Agent — {profile.name}</h1>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#93c5fd" }}>From: {profile.email} · {contacts.length.toLocaleString()} contacts loaded</p>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: "10px", flexWrap: "wrap" }}>
          {[["Total", contacts.length, "#60a5fa"], ["Selected", selected.size, "#a78bfa"], ["Sent", sentCount, "#4ade80"], ["Failed", failedCount, "#f87171"]].map(([l, v, c]) => (
            <div key={l} style={{ background: "rgba(0,0,0,0.35)", borderRadius: "8px", padding: "8px 14px", textAlign: "center" }}>
              <div style={{ fontSize: "19px", fontWeight: 700, color: c }}>{Number(v).toLocaleString()}</div>
              <div style={{ fontSize: "11px", color: "#94a3b8" }}>{l}</div>
            </div>
          ))}
          <button onClick={onReset} style={{ background: "rgba(0,0,0,0.3)", border: "1px solid #334155", borderRadius: "8px", padding: "8px 12px", color: "#94a3b8", cursor: "pointer", fontSize: "12px", alignSelf: "center" }}>⚙️ Edit Setup</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 330px", gap: "16px" }}>
        {/* Contact List */}
        <div>
          <div style={{ background: "#1e293b", borderRadius: "10px", padding: "12px", marginBottom: "12px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <input placeholder="🔍 Search name, company, title, email..."
              value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
              style={{ flex: 1, minWidth: "180px", background: "#0f172a", border: "1px solid #334155", borderRadius: "6px", padding: "8px 12px", color: "#e2e8f0", fontSize: "13px" }} />
            <button onClick={() => setSelected(prev => { const n = new Set(prev); paginated.forEach(c => n.add(c.email)); return n; })} style={btnStyle(false)}>Select Page</button>
            <button onClick={() => setSelected(new Set(filtered.map(c => c.email)))} style={btnStyle(false)}>Select All ({filtered.length.toLocaleString()})</button>
            <button onClick={() => setSelected(new Set())} style={btnStyle(selected.size === 0)}>Clear</button>
          </div>

          <div style={{ background: "#1e293b", borderRadius: "10px", overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#0f172a" }}>
                  {["", "Name / Email", "Company", "Title", "Status"].map((h, i) => (
                    <th key={i} style={{ padding: "10px 12px", textAlign: "left", color: "#64748b", fontWeight: 600 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paginated.map((c, i) => {
                  const isSel = selected.has(c.email);
                  return (
                    <tr key={c.email} onClick={() => toggleSelect(c.email)} onDoubleClick={() => setPreviewContact(c)}
                      style={{ background: isSel ? "#1e3a5f" : i % 2 === 0 ? "#1e293b" : "#162032", cursor: "pointer", borderBottom: "1px solid #1e2a3b" }}>
                      <td style={{ padding: "9px 12px" }}><input type="checkbox" checked={isSel} readOnly style={{ accentColor: "#3b82f6" }} /></td>
                      <td style={{ padding: "9px 12px" }}>
                        <div style={{ fontWeight: 600, color: "#e2e8f0" }}>{c.name}</div>
                        <div style={{ fontSize: "11px", color: "#64748b" }}>{c.email}</div>
                      </td>
                      <td style={{ padding: "9px 12px", color: "#94a3b8" }}>{c.company}</td>
                      <td style={{ padding: "9px 12px", color: "#64748b", fontSize: "12px" }}>{c.title}</td>
                      <td style={{ padding: "9px 12px", textAlign: "center" }}>
                        {statuses[c.email]
                          ? <span style={{ color: statusColor(c.email), fontWeight: 700, fontSize: "16px" }}>{statusIcon(c.email)}</span>
                          : <button onClick={e => { e.stopPropagation(); setPreviewContact(c); }} style={{ background: "none", border: "1px solid #334155", borderRadius: "4px", color: "#64748b", cursor: "pointer", fontSize: "10px", padding: "2px 6px" }}>Preview</button>
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "8px", marginTop: "10px" }}>
            <button onClick={() => setPage(1)} disabled={page === 1} style={btnStyle(page === 1)}>«</button>
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} style={btnStyle(page === 1)}>‹</button>
            <span style={{ color: "#94a3b8", fontSize: "13px" }}>Page {page} of {totalPages} ({filtered.length.toLocaleString()} results)</span>
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} style={btnStyle(page === totalPages)}>›</button>
            <button onClick={() => setPage(totalPages)} disabled={page === totalPages} style={btnStyle(page === totalPages)}>»</button>
          </div>
        </div>

        {/* Right Panel */}
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ background: "#1e293b", borderRadius: "10px", padding: "16px" }}>
            <h3 style={{ margin: "0 0 12px", fontSize: "15px", color: "#e2e8f0" }}>⚙️ Send Controls</h3>
            {[["Emails per batch", batchSize, setBatchSize, 1, 50], ["Delay between emails (sec)", delaySec, setDelaySec, 1, 60]].map(([label, val, setter, min, max]) => (
              <div key={label} style={{ marginBottom: "10px" }}>
                <label style={{ fontSize: "12px", color: "#94a3b8", display: "block", marginBottom: "4px" }}>{label}</label>
                <input type="number" value={val} onChange={e => setter(+e.target.value)} min={min} max={max}
                  style={{ width: "100%", background: "#0f172a", border: "1px solid #334155", borderRadius: "6px", padding: "6px 10px", color: "#e2e8f0", boxSizing: "border-box" }} />
              </div>
            ))}
            <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
              <button onClick={startSending} disabled={isSending || selected.size === 0}
                style={{ flex: 1, background: isSending || selected.size === 0 ? "#334155" : "linear-gradient(135deg,#2563eb,#7c3aed)", border: "none", borderRadius: "8px", padding: "12px", color: "#fff", fontWeight: 700, fontSize: "14px", cursor: isSending || selected.size === 0 ? "not-allowed" : "pointer" }}>
                {isSending ? "⏳ Sending..." : `🚀 Send ${selected.size.toLocaleString()} Emails`}
              </button>
              {isSending && <button onClick={() => { stopRef.current = true; }} style={{ background: "#dc2626", border: "none", borderRadius: "8px", padding: "12px 14px", color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: "18px" }}>⏹</button>}
            </div>
            {selected.size === 0 && <p style={{ fontSize: "11px", color: "#475569", margin: "8px 0 0", textAlign: "center" }}>Select contacts above to enable</p>}
            <button onClick={testConnection} disabled={isSending}
              style={{ width: "100%", marginTop: "10px", background: "none", border: "1px solid #334155", borderRadius: "6px", padding: "7px", color: "#64748b", cursor: "pointer", fontSize: "12px" }}>
              🔌 Test Gmail Connection
            </button>
          </div>

          {/* Email Preview */}
          {preview && (
            <div style={{ background: "#1e293b", borderRadius: "10px", padding: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                <h3 style={{ margin: 0, fontSize: "14px", color: "#e2e8f0" }}>📧 Email Preview</h3>
                <button onClick={() => setPreviewContact(null)} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "20px" }}>×</button>
              </div>
              <div style={{ fontSize: "11px", color: "#94a3b8", marginBottom: "3px" }}>To: <span style={{ color: "#60a5fa" }}>{previewContact.email}</span></div>
              <div style={{ fontSize: "11px", color: "#94a3b8", marginBottom: "10px" }}>Subject: <span style={{ color: "#e2e8f0", fontWeight: 600 }}>{preview.subject}</span></div>
              <div style={{ background: "#0f172a", borderRadius: "6px", padding: "10px", fontSize: "11px", color: "#cbd5e1", whiteSpace: "pre-wrap", maxHeight: "260px", overflowY: "auto", lineHeight: "1.6" }}>
                {preview.body}
              </div>
              <div style={{ marginTop: "8px", fontSize: "11px", color: "#64748b" }}>📎 {profile.resumeFileName} attached</div>
            </div>
          )}

          {/* Activity Log */}
          <div style={{ background: "#1e293b", borderRadius: "10px", padding: "16px", flex: 1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <h3 style={{ margin: 0, fontSize: "14px", color: "#e2e8f0" }}>📋 Activity Log</h3>
              <button onClick={() => setLog([])} style={{ background: "none", border: "1px solid #334155", borderRadius: "4px", padding: "3px 8px", color: "#64748b", cursor: "pointer", fontSize: "11px" }}>Clear</button>
            </div>
            <div style={{ maxHeight: "260px", overflowY: "auto", fontSize: "11px" }}>
              {log.length === 0 && <p style={{ color: "#475569", textAlign: "center", margin: "20px 0" }}>No activity yet.</p>}
              {log.map((entry, i) => (
                <div key={i} style={{ padding: "3px 0", borderBottom: "1px solid #1e293b", color: { success: "#4ade80", error: "#f87171", warn: "#fbbf24" }[entry.type] || "#94a3b8" }}>
                  <span style={{ color: "#475569", marginRight: "6px" }}>{entry.time}</span>{entry.msg}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <p style={{ textAlign: "center", fontSize: "11px", color: "#475569", marginTop: "12px" }}>
        Click to select · Double-click to preview · Emails sent via Gmail MCP · Resume auto-attached
      </p>
    </div>
  );
}

// ─── App Root ────────────────────────────────────────────────────────────────
export default function App() {
  const [profile, setProfile] = useState(null);
  const [contacts, setContacts] = useState(null);

  if (!profile || !contacts) {
    return <SetupScreen onDone={(p, c) => { setProfile(p); setContacts(c); }} />;
  }
  return <AgentScreen contacts={contacts} profile={profile} onReset={() => { setProfile(null); setContacts(null); }} />;
}
