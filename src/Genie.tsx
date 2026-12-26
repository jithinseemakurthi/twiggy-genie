import { GenieTip } from "./FoodGuide";
import { portion } from "../shared/nutrition";
import { OrderArt } from "./OrderArt";
import React, { useState, useEffect, useRef } from "react";
import {
  Star,
  MessageSquarePlus,
  Shuffle,
  ArrowRight,
  SlidersHorizontal,
  Trash2,
  ArrowUp,
  Mic,
  Volume2,
  VolumeX,
  ShoppingBag,
  UsersRound,
  Check,
  ChevronRight,
  Plus,
  Minus,
  Wallet, MapPin,
  Timer,
  ShieldCheck,
} from "lucide-react";
import "./genie.css";
import "./chat.css";
import { FoodPhoto, DishArt } from "./FoodPhoto";
import { GenieMark } from "./GenieMark";
import type { UiAction } from "../shared/ui-action";
type Api = (path: string, body?: any) => Promise<any>;
export function Genie({
  active,
  firstMessage,
  onStarted,
  refresh,
  api,
  user,
  shop,
  open,
  control,
}: {
  active: boolean;
  firstMessage?: string;
  onStarted: () => void;
  api: Api;
  refresh: () => Promise<any>;
  user: any;
  shop: any;
  open: (s: string, limit?: number) => void;
  control?: (action: UiAction) => void;
}) {
  const [composing, compose] = useState(false);
  const [moreIdeas, showIdeas] = useState(false);
  const [dialog, setDialog] = useState<any>({ history: [], revision: 0 }),
    [text, type] = useState(""),
    [stream, setStream] = useState(""),
    [busy, wait] = useState(false),
    [trace, setTrace] = useState<string[]>([]),
    [error, warn] = useState(""),
    [voice, speak] = useState(false),
    [micNote, notifyMic] = useState(""),
    [listening, listen] = useState(false),
    [status, setStatus] = useState(""),
    [ready, setReady] = useState(false);
  const log = useRef<HTMLDivElement>(null),
    mic = useRef<any>(null),
    stopTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const profile = user.profile;
  const cart = shop.cart;
  const sequence = useRef(0);
  const followLatest = useRef(true);
  async function sync() {
    const id = ++sequence.current;
    const [chat, basket] = await Promise.all([api("chat"), api("cart")]);
    if (sequence.current !== id) return;
    setDialog((old: any) => {
      if (
        old.revision === chat.revision &&
        !!old.pending === chat.pending &&
        !!old.choice === chat.choice &&
        old.requestBudget === chat.requestBudget &&
        old.history.length === chat.history.length &&
        old.history.at(-1)?.reply === chat.history.at(-1)?.reply
      )
        return old;
      return chat;
    });
    shop.setCart((previous: any) => {
      // A read-only refresh has no confirmation ID. Keep a live review
      // only while its server-priced cart is unchanged.
      if (
        previous?.confirmationId &&
        !basket.blocked &&
        previous.version === basket.version &&
        previous.total === basket.total &&
        previous.budget === basket.budget &&
        previous.address === basket.address &&
        previous.city === basket.city &&
        previous.eta === basket.eta &&
        Date.parse(previous.expires) > Date.now()
      )
        return previous;
      return basket;
    });
    setReady(true);
  }
  useEffect(() => {
    sync().catch((e) => warn(e.message));
    return () => {
      cancelVoice();
      window.speechSynthesis?.cancel();
    };
  }, [user.id]);
  useEffect(() => {
    if (busy) return;
    const resume = () => {
      if (document.visibilityState === "visible")
        Promise.all([refresh(), sync()]).catch((e) => warn(e.message));
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [busy, user.id]);
  useEffect(() => {
    if (!dialog.pending || !dialog.expires) return;
    const timer = setTimeout(
      () =>
        setDialog((old: any) => ({ ...old, pending: false, second: false })),
      Math.max(0, Date.parse(dialog.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [dialog.pending, dialog.expires]);
  React.useLayoutEffect(() => {
    if (!busy) return;
    // Bring the conversation back into view once per send. Leave people
    // free to scroll through previous turns while the reply streams.
    const panel = log.current?.closest(".conversation");
    if (panel && panel.getBoundingClientRect().top < 0)
      panel.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [busy]);
  React.useLayoutEffect(() => {
    if (log.current && followLatest.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [dialog, stream, trace, busy, status, cart?.version]);
  useEffect(() => {
    if (!dialog.order) return;
    setStatus("");
    const s = new EventSource("/api/stream/" + dialog.order);
    s.onmessage = (e) => {
      const state = JSON.parse(e.data).status;
      setStatus(state);
      if (["DELIVERED", "CANCELLED"].includes(state)) s.close();
    };
    return () => s.close();
  }, [dialog.order]);
  function cancelVoice() {
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = undefined;
    }
    const current = mic.current;
    mic.current = null;
    current?.abort();
    listen(false);
    notifyMic("");
  }
  useEffect(() => {
    if (!active) cancelVoice();
  }, [active]);
  function startRecognition(lang: string, prefix: string, allowFallback: boolean) {
    const Recognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!Recognition || !window.isSecureContext) {
      notifyMic(
        "Voice input needs Chrome or Edge (on localhost or HTTPS). On Windows, click the box and press Win + H for dictation.",
      );
      return;
    }
    try {
      const m = (mic.current = new Recognition());
      m.lang = lang;
      m.continuous = false;
      m.interimResults = true;
      m.maxAlternatives = 1;
      let heard = false;
      const silence = "No speech detected. Tap the mic and speak again.";
      m.onresult = (e: any) => {
        if (mic.current !== m) return;
        const words = Array.from(e.results, (r: any) =>
          (r?.[0]?.transcript ?? "").trim(),
        )
          .filter(Boolean)
          .join(" ")
          .trim();
        if (!words) return;
        heard = true;
        type([prefix, words].filter(Boolean).join(" ").slice(0, 600));
        speak(true);
      };
      m.onnomatch = () => {
        if (mic.current !== m) return;
        if (!heard)
          notifyMic("Couldn’t catch that clearly. Tap the mic and try again.");
      };
      m.onerror = (event: any) => {
        if (mic.current !== m) return;
        if (stopTimer.current) {
          clearTimeout(stopTimer.current);
          stopTimer.current = undefined;
        }
        mic.current = null;
        if (event.error === "language-not-supported" && allowFallback) {
          startRecognition("en-US", prefix, false);
          return;
        }
        listen(false);
        if (event.error === "aborted") return;
        const errors: Record<string, string> = {
          "not-allowed":
            "Allow microphone access in site and device settings, then tap the mic again.",
          "service-not-allowed":
            "This browser blocks speech recognition. Try Chrome/Edge or press Win + H for dictation.",
          "audio-capture":
            "No working microphone found. Check your mic settings and close other recording apps.",
          "no-speech": silence,
          network:
            "Browser speech service couldn’t connect (common in embedded/private browsers). Open in Chrome/Edge or press Win + H for dictation.",
          "language-not-supported":
            "Speech language isn't supported in this browser. Try Win + H for dictation.",
        };
        notifyMic(
          errors[event.error] ??
            "Voice input interrupted (" +
              (event.error || "unknown") +
              "). Tap the mic to retry.",
        );
      };
      m.onend = () => {
        if (mic.current !== m) return;
        if (stopTimer.current) {
          clearTimeout(stopTimer.current);
          stopTimer.current = undefined;
        }
        mic.current = null;
        listen(false);
        if (!heard) notifyMic(silence);
      };
      window.speechSynthesis?.cancel();
      listen(true);
      notifyMic("");
      m.start();
    } catch {
      if (stopTimer.current) {
        clearTimeout(stopTimer.current);
        stopTimer.current = undefined;
      }
      mic.current = null;
      listen(false);
      notifyMic(
        "Microphone unavailable. Check microphone access in site settings or press Win + H for dictation.",
      );
    }
  }
  function record() {
    if (mic.current) {
      const activeMic = mic.current;
      try {
        activeMic.stop();
      } catch {
        cancelVoice();
        return;
      }
      if (stopTimer.current) clearTimeout(stopTimer.current);
      stopTimer.current = setTimeout(() => {
        if (mic.current === activeMic) {
          mic.current = null;
          listen(false);
          try {
            activeMic.abort();
          } catch {}
        }
      }, 1500);
      return;
    }
    startRecognition("en-IN", text.trim(), true);
  }
  async function send(input: string) {
    const message = input.trim();
    if (!ready || !message || busy || mic.current) return;
    notifyMic("");
    sequence.current++;
    followLatest.current = true;
    compose(false);
    wait(true);
    warn("");
    type("");
    setTrace([]);
    setStream("");
    const history = [...dialog.history, { message, reply: "" }];
    let switched = false;
    setDialog({ ...dialog, history, pending: false, choice: false });
    try {
      const r = await fetch("/api/chat", {
        signal: AbortSignal.timeout(45000),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, revision: dialog.revision }),
      });
      if (!r.ok || !r.body)
        throw Error("Please refresh the conversation or sign in again.");
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let tail = "",
        done = false;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        const events = (tail + part.value).split("\n\n");
        tail = events.pop() || "";
        for (const event of events) {
          if (!event.startsWith("data: ")) continue;
          const data = JSON.parse(event.slice(6));
          if (data.type === "composing") compose(true);
          if (data.type === "tool")
            setTrace((old) =>
              data.stage === "running"
                ? [...old, "… " + data.name]
                : [
                    ...old.slice(0, -1),
                    (data.stage === "done" ? "✓ " : "× ") + data.name,
                  ],
            );
          if (data.type === "delta") setStream((s) => s + data.word);
          if (data.type === "fail") throw Error(data.message);
          if (data.type === "done") {
            done = true;
            switched = !!data.switched;
            setStream("");
            if (data.kind === "reset") {
              setDialog({ history: [], revision: data.revision });
              setTrace([]);
              setStatus("");
              window.speechSynthesis?.cancel();
              continue;
            }
            setDialog({
              revision: data.revision,
              order: data.order || dialog.order,
              pending: data.kind === "preview",
              expires: data.expires,
              version: data.version,
              second: data.second,
              choice: data.choice,
              replace: data.replace,
              retryDiet: data.retryDiet,
              requestBudget: data.requestBudget,
              history: [
                ...history.slice(0, -1),
                {
                  message,
                  turnId: data.turnId,
                  source: data.source,
                  reply: data.message,
                  dishName: data.dishName,
                  followUps: data.followUps,
                  offer: data.offer,
                },
              ].slice(-12),
            });
            let shouldSpeak = voice;
            if (data.uiAction?.type === "voice") {
              shouldSpeak = Boolean(data.uiAction.enabled);
              speak(shouldSpeak);
              if (!shouldSpeak) window.speechSynthesis?.cancel();
            } else if (data.uiAction && control) {
              control(data.uiAction);
            }
            if (shouldSpeak && window.speechSynthesis) {
              window.speechSynthesis.cancel();
              const spoken = String(data.message ?? "")
                .replace(/\*\*/g, "")
                .replace(/^- /gm, "");
              const utterance = new SpeechSynthesisUtterance(spoken);
              utterance.lang = "en-IN";
              window.speechSynthesis.speak(utterance);
            }
          }
        }
      }
      if (!done)
        throw Error("Connection interrupted. Check your cart before retrying.");
      if (switched) await refresh();
      shop.setCart(await api("cart"));
    } catch (e: any) {
      setStream("");
      warn(e.message);
      await sync().catch(() => setReady(false));
    } finally {
      wait(false);
    }
  }
  const started = useRef(false);
  useEffect(() => {
    if (!ready || busy || !firstMessage || started.current) return;
    started.current = true;
    onStarted();
    // A homepage prompt belongs only to the fresh demo that requested it.
    if (dialog.revision === 0 && !dialog.history.length)
      void send(firstMessage);
    else type(firstMessage);
  }, [ready, busy, firstMessage, dialog.revision]);
  const count = cart?.items.length || 0;
  const cartLimit = cart?.budget ?? profile.budget;
  const requestLimit = Math.min(dialog.requestBudget ?? Infinity, cartLimit);
  const pendingLimit = requestLimit < cartLimit;
  const budget = !count ? requestLimit : cartLimit;
  const limitLabel = !count && pendingLimit ? "Request" : "Cart";
  const single = count === 1 ? cart.items[0] : null;
  const latest = dialog.history.at(-1);
  const retrySnack =
    !busy &&
    /^No eligible match/.test(latest?.reply ?? "") &&
    /\bsnacks?\b/i.test(latest?.message) &&
    /tiffin|idli|dosa/i.test(latest?.message);
  const pending =
    dialog.pending &&
    count > 0 &&
    !cart.blocked &&
    !cart.confirmationId &&
    (dialog.version == null || dialog.version === cart.version);
  return (
    <section className="desk">
      <div className="conversation">
        <div className="genieHeading genieBar">
          <img
            className="genieAvatar"
            src="/genie-chat.svg"
            width="52"
            height="52"
            alt=""
          />
          <div>
            <div className="genieTitleRow">
              <strong>
                Genie <i className="online" />
              </strong>
              <div
                className="chatDietToggle"
                role="group"
                aria-label="Diet preference"
              >
                <button
                  type="button"
                  className="vegOption"
                  aria-pressed={profile.diet === "veg"}
                  disabled={busy || !ready || profile.diet === "veg"}
                  onClick={() => send("Set my saved diet to vegetarian")}
                >
                  <i aria-hidden="true" /> Veg
                </button>
                <button
                  type="button"
                  className="nonvegOption"
                  aria-pressed={profile.diet === "nonveg"}
                  disabled={busy || !ready || profile.diet === "nonveg"}
                  onClick={() => send("Set my saved diet to non-veg")}
                >
                  <i aria-hidden="true" /> Non-veg
                </button>
                {profile.diet !== "veg" && profile.diet !== "nonveg" && (
                  <span className="dietCurrent">{profile.diet}</span>
                )}
              </div>
            </div>
            <p>
              <span className="chatCity"><MapPin size={13} />{profile.city}</span>
              <button
                className="budgetShortcut"
                onClick={() => open("budget", budget)}
                disabled={busy}
              >
                <Wallet size={13} /> {limitLabel} limit ₹{budget}
                {budget !== profile.budget ? <span>Saved ₹{profile.budget}</span> : ""}
              </button>
            </p>
          </div>
          <button
            className="newChat"
            aria-label="New chat"
            title="New chat"
            disabled={busy || !ready}
            onClick={() => {
              if (
                window.confirm(
                  "Start a new chat? This clears your conversation and cart. Saved preferences and placed orders stay unchanged.",
                )
              )
                send("Start a new chat and clear cart");
            }}
          >
            <MessageSquarePlus size={17} />
            <span>New chat</span>
          </button>
          <button
            aria-label="Spoken replies"
            title="Spoken replies"
            aria-pressed={voice}
            onClick={() => {
              speak(!voice);
              window.speechSynthesis?.cancel();
            }}
          >
            {voice ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
        </div>
        <div
          className="transcript"
          ref={log}
          aria-live="polite"
          onScroll={(e) => {
            const el = e.currentTarget;
            followLatest.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }}
        >
          {!dialog.history.length && (
            <div className="welcome">
              <div className="chatCover">
                <span className="chatBurst" aria-hidden="true">
                  <img src="/genie-chat.svg" alt="" />
                </span>
                <small>
                  <GenieMark size={20} /> {profile.city} ·{" "}
                  {profile.diet === "nonveg"
                    ? "Non-veg"
                    : profile.diet === "veg"
                      ? "Vegetarian"
                      : profile.diet}
                </small>
                <h1>
                  What are you <em>craving?</em>
                </h1>
                <p>
                  Tell me what you’re in the mood for. I’ll compare dishes
                  within your budget.
                </p>
              </div>
              <div className="suggestions">
                {(moreIdeas
                  ? [
                      "Dosa under ₹" + Math.min(300, budget + 1),
                      "Suggest a light meal",
                      "Suggest a dessert",
                      "Biryani under ₹" + Math.min(500, budget + 1),
                    ]
                  : [
                      "Suggest a meal",
                      "Spicy veg under ₹" + Math.min(300, budget + 1),
                      "Bhai, kuch halka chahiye",
                      profile.diet === "nonveg"
                        ? "Suggest non-veg under ₹300"
                        : "Suggest a veg snack",
                    ]
                ).map((s, i) => {
                  return (
                    <button
                      key={s}
                      disabled={!ready || busy}
                      onClick={() =>
                        send(s.startsWith("Suggest") ? s : "Suggest " + s)
                      }
                    >
                      <FoodPhoto
                        index={
                          moreIdeas
                            ? [0, 5, 7, 2][i]
                            : [1, 4, 5, profile.diet === "nonveg" ? 2 : 3][i]
                        }
                        variant={
                          !moreIdeas && i === 3 && profile.diet === "nonveg"
                            ? 1
                            : 0
                        }
                      />
                      <span>{s}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {dialog.history.map((t: any, i: number) => (
            <div key={i}>
              <div className="mine">{t.message}</div>
              {t.reply && <div className="author">Genie</div>}
              {t.reply && (
                <div className={t.offer ? "bot mealOffer" : "bot"}>
                  {t.offer ? (
                    <MealOffer
                      disabled={busy || !ready}
                      send={send}
                      d={t.offer}
                      current={
                        i === dialog.history.length - 1 &&
                        (!t.offer.preview || pending)
                      }
                    />
                  ) : dialog.recovered && i === dialog.history.length - 1 ? (
                    "That earlier suggestion didn't match your non-veg request. Switch your saved diet to non-veg? Your cart will stay unchanged."
                  ) : dialog.retryDiet &&
                    !t.source &&
                    i === dialog.history.length - 1 ? (
                    "Your saved diet is " +
                    (profile.diet === "veg" ? "vegetarian" : profile.diet) +
                    ". I can look for non-veg options once you approve the switch."
                  ) : (
                    <>
                      {t.dishName && <DishArt name={t.dishName} />}
                      <FormattedText text={t.reply} />
                      {i === dialog.history.length - 1 &&
                        !busy &&
                        ready &&
                        t.followUps?.length > 0 && (
                          <div
                            className="genieFollowUps inlineFollowUps"
                            role="group"
                            aria-label="Suggested next questions"
                          >
                            {t.followUps.map((chip: { label: string; prompt: string }) => (
                              <button
                                key={chip.label}
                                type="button"
                                disabled={busy || !ready}
                                onClick={() => send(chip.prompt)}
                              >
                                {chip.label}
                              </button>
                            ))}
                          </div>
                        )}
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {stream && <div className="bot">{stream}</div>}
          {busy && !stream && (
            <p role="status" className="working">
              <span className="thinking" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {composing
                ? "Putting my answer together…"
                : trace.some((t) => t.includes("get_menu"))
                  ? "Comparing dishes…"
                  : trace.some((t) => t.includes("search_restaurants"))
                    ? "Checking nearby menus…"
                    : "Checking your request…"}
            </p>
          )}
          {trace.length > 0 && (
            <details className="trace">
              <summary>
                Activity · {trace.length}{" "}
                {trace.length === 1 ? "step" : "steps"}
              </summary>
              {trace.map((t, i) => (
                <code
                  key={i}
                  style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
                >
                  {t.replaceAll("_", " ")}
                </code>
              ))}
            </details>
          )}
          {status && (
            <button
              className="track"
              onClick={() => shop.trackOrder(dialog.order)}
            >
              <Check size={16} /> {status.replaceAll("_", " ")} ·{" "}
              {status === "CANCELLED" ? "View order" : "Track delivery"}{" "}
              <ArrowRight size={16} />
            </button>
          )}
          {error && (
            <p role="alert">
              {error}
              {!ready && (
                <button
                  onClick={() =>
                    sync()
                      .then(() => warn(""))
                      .catch((e) => warn(e.message))
                  }
                >
                  Reconnect chat
                </button>
              )}
            </p>
          )}
        </div>
        <div
          className={
            "actions" + (dialog.retryDiet && !busy ? " switchPanel" : "")
          }
        >
          {retrySnack && (
            <button className="ink" onClick={() => send(latest.message)}>
              Find a snack instead
            </button>
          )}
          {dialog.retryDiet && !busy && (
            <>
              <div className="dietSummary">
                <span>Switch to non-veg?</span>
                <strong>
                  Up to ₹
                  {dialog.retryDiet.match(/₹(\d+)/)?.[1] ?? profile.budget}
                </strong>
              </div>
              <p>
                Updates your saved diet.{" "}
                {count
                  ? "Your ₹" + cart.total + " cart stays untouched."
                  : "Nothing will be added."}
              </p>
              <button
                className="ink"
                onClick={() => send("Switch to non-veg and suggest")}
              >
                Switch to non-veg & suggest
              </button>
              <button onClick={() => send("Keep current diet")}>
                Keep current diet
              </button>
            </>
          )}
          {!busy && pending && (
            <>
              <button
                disabled={busy}
                className="ink"
                onClick={() => send("Yes")}
              >
                {dialog.second ? "Confirm again" : "Yes, confirm"}
              </button>
              <button disabled={busy} onClick={() => send("No")}>
                No, thanks
              </button>
            </>
          )}
          {dialog.choice && dialog.replace && !busy && (
            <button
              className="ink"
              onClick={() => send("Replace my cart with this")}
            >
              Replace cart & review
            </button>
          )}
          {dialog.choice && !busy && (
            <button onClick={() => send("Something else please")}>
              Another option
            </button>
          )}
          {dialog.choice && !dialog.replace && (
            <button
              className="ink"
              disabled={busy}
              onClick={() => send("Add it")}
            >
              Add it
            </button>
          )}
          {count > 0 &&
            !pending &&
            !cart.blocked &&
            !dialog.retryDiet &&
            !dialog.replace && (
              <button disabled={busy} onClick={() => send("Review order")}>
                Review ₹{cart.total}
              </button>
            )}
        </div>
        {single &&
          !dialog.replace &&
          !busy &&
          !dialog.second &&
          !cart.blocked &&
          !dialog.retryDiet && (
            <div className="quickEdits" aria-label="Quick cart changes">
              <button
                onClick={() => send("take one off")}
                aria-label="Decrease quantity"
              >
                <Minus size={16} />
              </button>
              <strong>{single.quantity}</strong>
              <button
                onClick={() => send("add one more")}
                aria-label="Increase quantity"
              >
                <Plus size={16} />
              </button>
              <button onClick={() => send("swap it for something cheaper")}>
                Cheaper
              </button>
              {single.spice_level > 0 && (
                <button
                  onClick={() => send("swap it for something less spicy")}
                >
                  Milder
                </button>
              )}
            </div>
          )}
        {!dialog.history.length && !count && (
          <div className="shortcuts">
            <button className="shuffle" onClick={() => showIdeas((v) => !v)}>
              <Shuffle size={15} />
              {moreIdeas ? "First ideas" : "More ideas"}
            </button>
            <button onClick={() => (location.hash = "explore")}>
              <ShoppingBag size={15} /> Browse menus
            </button>
            <button onClick={() => open("profile")}>
              <SlidersHorizontal size={15} /> Set preferences
            </button>
          </div>
        )}
        {(listening || micNote) && (
          <div className="micFeedback" role={listening ? "status" : "alert"}>
            {listening ? "Listening… Tap the mic to finish." : micNote}
            {!listening && (
              <button type="button" onClick={() => notifyMic("")}>
                Dismiss
              </button>
            )}
          </div>
        )}
        <form
          className="compose"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <button
            type="button"
            title="Dictate and review before sending"
            aria-label="Voice input"
            aria-pressed={listening}
            disabled={busy}
            onClick={record}
          >
            <Mic size={19} />
          </button>
          <input
            value={text}
            maxLength={600}
            aria-label="Message Genie"
            placeholder={
              listening
                ? "Listening…"
                : dialog.retryDiet
                  ? "Type yes or no…"
                  : dialog.choice
                    ? "Try “Which pick has more protein?”"
                    : pending
                      ? "Ask about your cart…"
                      : "Ask in English or Hinglish…"
            }
            readOnly={listening}
            onChange={(e) => {
              notifyMic("");
              type(e.target.value);
            }}
          />
          <button
            className="send"
            aria-label="Send message"
            disabled={busy || !ready || !text.trim() || listening}
          >
            <ArrowUp />
          </button>
        </form>
      </div>
      <aside className="basket">
        <div className="genieHeading">
          <ShoppingBag size={22} />
          <strong>Your cart</strong>
          <span className="bagCount">
            {cart?.items.reduce((n: number, d: any) => n + d.quantity, 0) ?? 0}
          </span>
          <button onClick={() => open("cart")} disabled={busy}>
            Edit
          </button>
        </div>
        {!count ? (
          <div className="emptyBag">
            <OrderArt stage="cart" />
            <strong>Your cart is empty</strong>
            <p>Ask Genie for a dish or browse nearby menus.</p>
            <a href="#explore">
              Browse restaurants <ArrowRight size={15} />
            </a>
          </div>
        ) : (
          <>
            <p className="eta">
              <Timer size={16} />
              {cart.items[0].restaurant} · {cart.eta} min
            </p>
            {cart.items.map((d: any) => (
              <div className="line cartDish" key={d.id}>
                <DishArt name={d.name} />
                <div>
                  <strong>{d.name}</strong>
                  <div className="adjust">
                    {[-1, 1].map((delta) => (
                      <React.Fragment key={delta}>
                        {delta === 1 && <span>{d.quantity}</span>}
                        <button
                          aria-label={
                            (delta === 1
                              ? "Add one "
                              : d.quantity > 1
                                ? "Take one off "
                                : "Remove ") + d.name
                          }
                          disabled={
                            busy ||
                            shop.busy ||
                            (delta === 1 && d.quantity >= 99)
                          }
                          onClick={() =>
                            shop.edit(
                              d.quantity + delta === 0
                                ? { action: "remove", dish: d.id }
                                : {
                                    action: "set",
                                    dish: d.id,
                                    quantity: d.quantity + delta,
                                  },
                              false,
                            )
                          }
                        >
                          {delta === 1 ? (
                            <Plus size={15} />
                          ) : d.quantity > 1 ? (
                            <Minus size={15} />
                          ) : (
                            <Trash2 size={14} />
                          )}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
                <strong>₹{d.price * d.quantity}</strong>
              </div>
            ))}
            <div className="line grand" aria-live="polite">
              <strong>Total</strong>
              <strong>₹{cart.total}</strong>
            </div>
            {cart.blocked && <p role="alert">{cart.blocked}</p>}
          </>
        )}
        <div className="budgetBox">
          <div>
            <Wallet size={16} /> {limitLabel} limit{" "}
            <strong>
              ₹{cart?.total ?? 0} / ₹{budget}
            </strong>
            <button
              className="editBudget"
              onClick={() => open("budget", budget)}
              disabled={busy || shop.busy}
            >
              Edit budget
            </button>
          </div>
          <progress
            aria-label="Budget used"
            value={cart?.total ?? 0}
            max={budget}
          />
          <p>
            {(cart?.total ?? 0) > budget
              ? "Over budget by ₹" + (cart.total - budget)
              : "₹" + (budget - (cart?.total ?? 0)) + " remaining"}
          </p>
          {budget !== profile.budget && (
            <p className="limitHint">
              Saved budget ₹{profile.budget} ·{" "}
              {count
                ? "The limit applies to the whole cart."
                : "This limit applies when added."}
            </p>
          )}
          {count > 0 && pendingLimit && (
            <p className="limitHint">New request limit ₹{requestLimit}</p>
          )}
        </div>
        {count > 0 && (
          <button
            className="ink checkout"
            onClick={shop.review}
            disabled={busy || shop.busy || !!cart.blocked}
          >
            Review & place order · ₹{cart.total} <ArrowRight size={17} />
          </button>
        )}
        <div className="preferences">
          <small>Food preferences</small>
          <p>
            {profile.diet === "nonveg"
              ? "Non-veg"
              : profile.diet === "veg"
                ? "Vegetarian"
                : profile.diet}{" "}
            ·{" "}
            {profile.allergens.length
              ? "Avoid " + profile.allergens.join(", ")
              : "No allergies saved"}
          </p>
          <button aria-label="Edit preferences" onClick={() => open("profile")}>
            <SlidersHorizontal size={17} />
          </button>
        </div>
        <button
          className="groupLink"
          title="Invite others to share an order"
          onClick={() => open("group")}
        >
          <UsersRound size={17} />
          Group order
        </button>
        <p className="simulation">
          <ShieldCheck size={18} /> Simulated orders · No charges
        </p>
      </aside>
    </section>
  );
}

function MealOffer({
  disabled,
  d,
  current,
  send,
}: {
  d: any;
  current: boolean;
  disabled: boolean;
  send: (s: string) => void;
}) {
  if (!current)
    return (
      <div className="pastOffer">
        <DishArt name={d.name} />
        <div>
          <b>
            {d.quantity} × {d.name}
          </b>
          <p>
            {d.restaurant} · ₹{d.price * d.quantity} · {d.eta} min
          </p>
        </div>
      </div>
    );
  return (
    <>
      {(d.explanation || d.note) && (
        <div className="genieReason">
          <FormattedText text={d.explanation || d.note} />
        </div>
      )}
      <div className="offerInfo">
        <DishArt name={d.name} />
        <div>
          <small>
            {d.preview
              ? "Order review · "
              : d.snack
                ? "Street snack · "
                : d.switched
                  ? "Switched to "
                  : ""}
            {d.diet === "nonveg"
              ? "Non-veg"
              : d.diet === "veg"
                ? "Vegetarian"
                : "Egg"}
          </small>
          <h3>
            {d.quantity > 1 ? d.quantity + " × " : ""}
            {d.name}
          </h3>
          <p>{d.restaurant}</p>
          <div className="offerStats">
            <b>₹{d.price * d.quantity}</b>
            <span>{d.eta} min</span>
            {d.rating != null && (
              <span className="dishSignals">
                <Star size={12} fill="currentColor" />
                {d.rating} · Spice {d.spice}/5
              </span>
            )}
          </div>
          {(d.allergens?.length > 0 || d.estimated) && (
            <p className="offerMetaSub">
              {[
                d.allergens?.length > 0
                  ? "Contains " +
                    d.allergens.join(", ").replaceAll("_", " ")
                  : "",
                d.estimated ? "City centre estimate" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      </div>
      {!d.preview && !d.nutrition && (
        <GenieTip
          name={d.name}
          send={send}
          disabled={disabled}
          compact={!!d.explanation}
        />
      )}
      {!d.preview && d.picks?.length > 1 && (
        <details
          className="compareMeals"
          onToggle={(e) => {
            if (e.currentTarget.open)
              e.currentTarget.scrollIntoView({ block: "nearest" });
          }}
        >
          <summary>
            Compare {d.picks.length} picks <ChevronRight size={16} />
          </summary>
          {d.picks.map((p: any) => (
            <button
              type="button"
              aria-pressed={p.selected}
              disabled={disabled || p.selected}
              key={p.index}
              onClick={() => send("Show pick " + p.index)}
            >
              <span>{p.index}</span>
              <div>
                <strong>{p.name}</strong>
                <small>
                  {p.restaurant} {p.rating != null && "· ★ " + p.rating} ·{" "}
                  {p.eta} min · Spice {p.spice}/5
                  {portion(p.name) && (
                    <>
                      <br />~{portion(p.name)?.kcal} kcal ·{" "}
                      {portion(p.name)?.protein} g protein per serving
                    </>
                  )}
                </small>
              </div>
              <b>₹{p.price}</b>
              {p.selected ? <Check size={15} /> : <ChevronRight size={15} />}
            </button>
          ))}
        </details>
      )}
      {!d.preview && (
        <div
          className="genieFollowUps"
          role="group"
          aria-label="Ask about this pick"
        >
          {(d.followUps?.length
            ? d.followUps
            : [
                { label: "Order now", prompt: "Add it" },
                { label: "Check my budget", prompt: "Would it fit within my budget?" },
                {
                  label: "Carbs & fat",
                  prompt: "How many carbs and how much fat does this have?",
                },
                { label: "Why this pick?", prompt: "Why is this a lighter option?" },
              ]
          ).map((chip: { label: string; prompt: string }) => (
            <button
              key={chip.label}
              type="button"
              disabled={disabled}
              onClick={() => send(chip.prompt)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}
      {(d.preview || d.replace) && (
        <div className="offerNote">
          {d.preview || "Your cart is unchanged. Replace it with this meal?"}
        </div>
      )}
    </>
  );
}
function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    ),
  );
}

function FormattedText({ text }: { text: string }) {
  const lines = text.split("\n").filter((line) => line.trim().length > 0);
  const blocks: { bullet: boolean; lines: string[] }[] = [];
  for (const line of lines) {
    const bullet = /^[-•]\s+/.test(line);
    const cleaned = bullet ? line.replace(/^[-•]\s+/, "") : line;
    const prev = blocks.at(-1);
    if (prev && prev.bullet === bullet) prev.lines.push(cleaned);
    else blocks.push({ bullet, lines: [cleaned] });
  }
  return (
    <>
      {blocks.map((block, index) =>
        block.bullet ? (
          <ul className="genieList" key={index}>
            {block.lines.map((item, idx) => (
              <li key={idx}>{renderInlineBold(item)}</li>
            ))}
          </ul>
        ) : (
          <div className="geniePara" key={index}>
            {block.lines.map((item, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <br />}
                {renderInlineBold(item)}
              </React.Fragment>
            ))}
          </div>
        ),
      )}
    </>
  );
}

export function Group({ api, rows }: { api: Api; rows: any[] }) {
  const [id, setId] = useState(location.hash.slice(7)),
    [data, set] = useState<any>(),
    [preview, review] = useState<any>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [copied, copy] = useState(false);
  const [restaurant, choose] = useState("");
  function change(room: string) {
    location.hash = room ? "group=" + room : "";
    setId(room);
    set(undefined);
    review(null);
    warn("");
    copy(false);
  }
  function update(next: any) {
    set((old: any) =>
      old && (old.version > next.version || old.placed) ? old : next,
    );
    review((p: any) =>
      p && next.version === p.groupVersion && !next.placed ? p : null,
    );
  }
  useEffect(() => {
    if (!id) return;
    let active = true;
    async function load() {
      try {
        const next = await api("group/" + encodeURIComponent(id) + "/read", {});
        if (active) update(next);
      } catch (e: any) {
        if (active) warn(e.message);
      }
    }
    load();
    const timer = setInterval(load, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id]);
  async function act(op: string, body: any = {}) {
    wait(true);
    warn("");
    try {
      const r = await api(
        op === "create"
          ? "group"
          : "group/" + encodeURIComponent(id) + "/" + op,
        body,
      );
      if (op === "create") change(r.id);
      else if (op === "edit") update(r);
      else if (r.confirmationId) review(r);
      else {
        review(null);
        set({ ...data, placed: true });
      }
    } catch (e: any) {
      warn(e.message);
      review(null);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!id ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act("create", { restaurant });
          }}
        >
          <p>
            Choose one restaurant and share a two-hour invite. Everyone uses
            their own profile. Only the host can confirm.
          </p>
          <select
            required
            aria-label="Group restaurant"
            value={restaurant}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Choose restaurant</option>
            {rows
              .filter((r) => r.is_open)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
          <button className="ink" disabled={busy}>
            Start group
          </button>
        </form>
      ) : (
        <>
          {data && (
            <>
              <strong>
                {data.restaurant} · {data.city}
              </strong>
              {data.placed ? (
                <p>Group order placed. The host can track it in Orders.</p>
              ) : (
                <>
                  <p>
                    Anyone with this link and a profile in {data.city} can
                    contribute and see the shared items.
                  </p>
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          location.origin +
                            "/?city=" +
                            data.city +
                            "#group=" +
                            id,
                        );
                        copy(true);
                      } catch {
                        warn("Copy the invitation URL from the address bar.");
                      }
                    }}
                  >
                    {copied ? "Copied" : "Copy invite link"}
                  </button>
                  {data.lines.map((l: any, i: number) => (
                    <div key={i} className="line">
                      <div>
                        {l.mine ? "You" : l.label} · {l.quantity} × {l.name}
                        <p>₹{l.subtotal}</p>
                      </div>
                      {l.mine && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            act("edit", { dish: l.dish, quantity: 0 })
                          }
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="receipt">
                    Shared total · ₹{data.total}
                    {data.host &&
                      data.total > 0 &&
                      (preview ? (
                        <>
                          <p>
                            {preview.address || preview.city} · {preview.eta}{" "}
                            min · ₹{preview.total}
                          </p>
                          <button
                            disabled={busy}
                            className="ink"
                            onClick={() =>
                              act("place", {
                                confirmed: true,
                                confirmationId: preview.confirmationId,
                                secondApproval: preview.secondApproval,
                              })
                            }
                          >
                            {preview.secondApproval
                              ? "Confirm again"
                              : "Confirm group order"}
                          </button>
                        </>
                      ) : (
                        <button disabled={busy} onClick={() => act("preview")}>
                          Review group order
                        </button>
                      ))}
                  </div>
                  <p>
                    Only dishes compatible with your profile and the host are
                    listed.
                  </p>
                  {data.menu.map((d: any) => (
                    <div className="dish" key={d.id}>
                      <DishArt name={d.name} />
                      <div>
                        {d.name}
                        <p>
                          ₹{d.price} ·{" "}
                          {d.allergens.join(", ") || "No listed allergens"}
                        </p>
                      </div>
                      <button
                        disabled={busy}
                        onClick={() =>
                          act("edit", {
                            dish: d.id,
                            quantity:
                              1 +
                              (data.lines.find(
                                (l: any) => l.dish === d.id && l.mine,
                              )?.quantity || 0),
                          })
                        }
                      >
                        Add
                      </button>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
          <button onClick={() => change("")}>Leave this view</button>
        </>
      )}
    </>
  );
}
