import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { Highlight, themes } from 'prism-react-renderer';
import './App.css';

const API_URL = (
  import.meta.env.VITE_API_URL || 'https://maya-x6mt.onrender.com'
).replace(/\/+$/, '');
const STORAGE_KEY = 'maya_sessions_v1';
const MOBILE_BREAKPOINT = 820;

const SUGGESTIONS = [
  'What can you help me with?',
  'Write a quick Python script',
  'Explain FastAPI dependency injection',
];

function CodeBlock({ className, children }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : 'text';
  const code = String(children).replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!match) {
    return <code className="inline-code">{children}</code>;
  }

  return (
    <div className="code-block-wrap">
      <div className="code-toolbar">
        <span className="code-lang">{language}</span>
        <button type="button" className="copy-btn" onClick={handleCopy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <Highlight theme={themes.nightOwl} code={code} language={language}>
        {({ style, tokens, getLineProps, getTokenProps }) => (
          <pre style={style} className="code-pre">
            <code>
              {tokens.map((line, i) => (
                <div key={i} {...getLineProps({ line })}>
                  {line.map((token, key) => (
                    <span key={key} {...getTokenProps({ token })} />
                  ))}
                </div>
              ))}
            </code>
          </pre>
        )}
      </Highlight>
    </div>
  );
}

const createDefaultSession = () => ({
  id: `session_${Date.now()}`,
  title: 'New Chat',
  messages: [
    {
      role: 'assistant',
      text: 'Hello! I am MAYA, your AI agent. Ask me anything, or pick a prompt below.',
    },
  ],
});

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT;

export default function App() {
  const [sessions, setSessions] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {
      // fallback
    }
    return [createDefaultSession()];
  });

  const [activeId, setActiveId] = useState(() => sessions[0].id);
  const [sidebarOpen, setSidebarOpen] = useState(() => !isMobileViewport());
  const [input, setInput] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('checking');
  const [controller, setController] = useState(null);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  const activeSession =
    sessions.find((s) => s.id === activeId) || sessions[0];
  const messages = activeSession.messages;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // ignore quota errors
    }
  }, [sessions]);

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((res) => (res.ok ? setStatus('online') : setStatus('offline')))
      .catch(() => setStatus('offline'));
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, activeId]);

  useEffect(() => {
    if (!selectedImage) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedImage);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedImage]);

  const resizeTextarea = (el) => {
    if (!el) return;
    el.style.height = '36px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 36), 140);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 140 ? 'auto' : 'hidden';
  };

  const updateSessionMessages = (sessionId, updater) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextMessages = updater(s.messages);
        const firstUser = nextMessages.find((m) => m.role === 'user');
        const nextTitle = firstUser
          ? firstUser.text.replace(/^\[Image:.*?\]\s*/, '').slice(0, 28) || 'Image Chat'
          : s.title;
        return { ...s, title: nextTitle, messages: nextMessages };
      })
    );
  };

  const newChat = () => {
    const fresh = createDefaultSession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    setSelectedImage(null);
    setInput('');
    if (isMobileViewport()) setSidebarOpen(false);
  };

  const selectSession = (id) => {
    setActiveId(id);
    if (isMobileViewport()) setSidebarOpen(false);
  };

  const deleteSession = (id) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fallback = createDefaultSession();
        setActiveId(fallback.id);
        return [fallback];
      }
      if (activeId === id) setActiveId(remaining[0].id);
      return remaining;
    });
  };

  const clearCurrentChat = () => {
    updateSessionMessages(activeSession.id, () => [
      {
        role: 'assistant',
        text: 'Conversation cleared. How can I help you next?',
      },
    ]);
  };

  const stopGenerating = () => {
    controller?.abort();
    setController(null);
    setLoading(false);
  };

  const handlePaste = (e) => {
    const imgItem = Array.from(e.clipboardData?.items || []).find((i) =>
      i.type.startsWith('image/')
    );
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) setSelectedImage(file);
    }
  };

  const sendMessage = async (textToSend) => {
    const trimmed = (textToSend ?? input).trim();
    if ((!trimmed && !selectedImage) || loading) return;

    const sessionId = activeSession.id;
    const currentImage = selectedImage;
    const currentPreview = previewUrl;
    const currentText = trimmed || 'What is in this image?';

    updateSessionMessages(sessionId, (prev) => [
      ...prev,
      {
        role: 'user',
        text: currentImage
          ? `[Image: ${currentImage.name}] ${currentText}`
          : currentText,
        imageUrl: currentPreview,
      },
    ]);

    setInput('');
    setSelectedImage(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    resizeTextarea(textareaRef.current);

    const ac = new AbortController();
    setController(ac);
    setLoading(true);

    try {
      let res;
      if (currentImage) {
        const formData = new FormData();
        formData.append('file', currentImage);
        formData.append('prompt', currentText);
        formData.append('session_id', sessionId);

        res = await fetch(`${API_URL}/analyze-image`, {
          method: 'POST',
          body: formData,
          signal: ac.signal,
        });
      } else {
        res = await fetch(`${API_URL}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: currentText, session_id: sessionId }),
          signal: ac.signal,
        });
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Server error');

      updateSessionMessages(sessionId, (prev) => [
        ...prev,
        { role: 'assistant', text: data.reply },
      ]);
      setStatus('online');
    } catch (err) {
      if (err.name === 'AbortError') {
        updateSessionMessages(sessionId, (prev) => [
          ...prev,
          { role: 'assistant', text: 'Generation stopped.' },
        ]);
      } else {
        updateSessionMessages(sessionId, (prev) => [
          ...prev,
          {
            role: 'assistant',
            text: `Unable to reach backend: ${err.message}`,
            error: true,
          },
        ]);
        setStatus('offline');
      }
    } finally {
      setLoading(false);
      setController(null);
    }
  };

  return (
    <div className="viewport">
      <div className="glow glow-1" />
      <div className="glow glow-2" />

      <div className="workspace">
        {sidebarOpen && isMobileViewport() && (
          <div
            className="sidebar-backdrop"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {sidebarOpen && (
          <aside className="sidebar">
            <div className="sidebar-top">
              <button type="button" className="new-chat-btn" onClick={newChat}>
                + New Chat
              </button>
            </div>
            <div className="session-list">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`session-item ${s.id === activeSession.id ? 'active' : ''}`}
                  onClick={() => selectSession(s.id)}
                >
                  <span className="session-title">{s.title}</span>
                  <button
                    type="button"
                    className="session-del"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSession(s.id);
                    }}
                    title="Delete chat"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </aside>
        )}

        <div className="chat-shell">
          <header className="chat-header">
            <div className="brand">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSidebarOpen((v) => !v)}
                title="Toggle chats"
              >
                ☰
              </button>
              <div className={`maya-orb ${loading ? 'active' : ''}`} />
              <div>
                <h1>MAYA</h1>
                <span className="subtitle">Autonomous AI Agent</span>
              </div>
            </div>

            <div className="header-actions">
              <div className={`status-pill ${status}`}>
                <span className="dot" />
                {status === 'online'
                  ? 'Online'
                  : status === 'offline'
                    ? 'Offline'
                    : 'Connecting'}
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={clearCurrentChat}
              >
                Clear
              </button>
            </div>
          </header>

          <main className="chat-body">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`message-row ${msg.role === 'user' ? 'user' : 'assistant'}`}
              >
                {msg.role === 'assistant' && <div className="avatar">M</div>}
                <div className={`bubble ${msg.error ? 'error' : ''}`}>
                  {msg.imageUrl && (
                    <img
                      src={msg.imageUrl}
                      alt="Uploaded"
                      className="bubble-image"
                    />
                  )}
                  {msg.role === 'assistant' && !msg.error ? (
                    <ReactMarkdown
                      remarkPlugins={[remarkMath]}
                      rehypePlugins={[rehypeKatex]}
                      components={{ code: CodeBlock }}
                    >
                      {msg.text}
                    </ReactMarkdown>
                  ) : (
                    msg.text
                  )}
                </div>
                {msg.role === 'user' && (
                  <div className="avatar user-avatar">Y</div>
                )}
              </div>
            ))}

            {messages.length === 1 && !loading && (
              <div className="suggestions">
                {SUGGESTIONS.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="chip"
                    onClick={() => sendMessage(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div className="message-row assistant">
                <div className="avatar">M</div>
                <div className="bubble typing-bubble">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </main>

          {previewUrl && (
            <div className="attachment-bar">
              <img src={previewUrl} alt="Preview" className="thumb" />
              <span className="thumb-name">{selectedImage?.name}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSelectedImage(null)}
              >
                Remove
              </button>
            </div>
          )}

          <form
            className="input-dock"
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setSelectedImage(f);
              }}
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              title="Attach image"
            >
              Img
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onPaste={handlePaste}
              onChange={(e) => {
                setInput(e.target.value);
                resizeTextarea(e.target);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Message MAYA... (Ctrl+V to paste image)"
              disabled={loading}
            />

            {loading ? (
              <button type="button" className="send-btn" onClick={stopGenerating}>
                Stop
              </button>
            ) : (
              <button
                type="submit"
                className="send-btn"
                disabled={!input.trim() && !selectedImage}
              >
                Send
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}