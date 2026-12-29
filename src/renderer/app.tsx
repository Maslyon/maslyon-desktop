import { type ReactNode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Api } from "../main/preload";
import type { AppState, Feature, Language, State } from "../shared/types";
import { Alert, Button, Icon, type IconName, Menu, Ring, Row, Segmented, Switch } from "./controls";
import { size, type Text, texts } from "./text";
import "./studio.css";
import "./app.css";

declare global {
  interface Window { maslyon: Api }
}
const { run, onState, onWindow, onPage, drawsWindowButtons } = window.maslyon;

type Page = "apps" | "claude" | "updates" | "settings";
type Common = { state: State; t: Text };
type One = Common & { app: AppState };
const PAGES: Page[] = ["apps", "claude", "updates", "settings"];

const Logo = ({ app, width }: { app: AppState; width: number }) =>
  app.icon ? <img className="icon" src={app.icon} width={width} height={width} alt="" draggable={false} /> : <span className="icon blank" style={{ width, height: width }} />;

const Shot = ({ feature }: { feature?: Feature }) =>
  feature ? (
    <>
      <img className="shot light" src={feature.light} alt="" draggable={false} />
      <img className="shot dark" src={feature.dark} alt="" draggable={false} />
    </>
  ) : null;

const TURN = 5000;
/** The features one after the other, by themselves or by hand. After the last comes a copy of the first, so that it never runs back. */
const Tour = ({ app, t, onClick }: { app: AppState; t: Text; onClick?: () => void }) => {
  const { features } = app;
  const count = features.length;
  const track = useRef<HTMLDivElement>(null);
  const goal = useRef<number>(undefined);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const go = (index: number, behavior: ScrollBehavior = still ? "instant" : "smooth") => {
    goal.current = index;
    track.current?.scrollTo({ left: index * track.current.clientWidth, behavior });
  };
  const back = () => {
    if (at === 0) go(count, "instant");
    go((at || count) - 1);
  };
  const settle = () => {
    const { scrollLeft, clientWidth } = track.current!;
    const index = Math.round(scrollLeft / clientWidth);
    // Going back from the first starts at the copy, and has only just left
    if (index === count && goal.current === count - 1) return;
    if (index === count) go(0, "instant");
    goal.current = undefined;
    setAt(index % count);
  };
  useEffect(() => {
    if (count < 2 || held || still) return;
    const timer = setTimeout(() => document.visibilityState === "visible" && go(at + 1), TURN);
    return () => clearTimeout(timer);
  }, [at, held, count]);
  // Another width moves what is shown
  useEffect(() => {
    let width = track.current!.clientWidth;
    const watch = new ResizeObserver(() => {
      // It also reports once at the start, which must not undo a click
      if (width === track.current!.clientWidth) return;
      width = track.current!.clientWidth;
      go(at, "instant");
    });
    watch.observe(track.current!);
    return () => watch.disconnect();
  }, [at]);

  return (
    <section className="tour" aria-roledescription="carousel" aria-label={`${app.name}, ${t.features}`}>
      <div className="slides" ref={track} onScrollEnd={settle} onClick={onClick}>
        {[...features, ...(count > 1 ? [features[0]!] : [])].map((feature, index) => (
          <div className="slide" key={index} aria-hidden={index !== at}>
            <strong className="caption">{feature.title}</strong>
            <div className="frame"><Shot feature={feature} /></div>
          </div>
        ))}
      </div>
      {count > 1 && (
        <div className="steps" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={(event) => setHeld(event.target.matches(":focus-visible"))} onBlur={() => setHeld(false)}>
          <button type="button" className="icon-button turned" aria-label={t.previous} onClick={back}><Icon name="chevron" /></button>
          {features.map((feature, index) => (
            <button type="button" className="dot" key={feature.title} aria-label={feature.title} aria-current={index === at || undefined} onClick={() => go(index)} />
          ))}
          <button type="button" className="icon-button" aria-label={t.next} onClick={() => go(at + 1)}><Icon name="chevron" /></button>
        </div>
      )}
    </section>
  );
};

const Progress = ({ app, t }: One) => {
  const job = app.job!;
  if (job.phase === "install") return <Ring label={job.total ? t.installing : t.removing} />;
  return <Ring part={job.phase === "download" ? job.done / job.total : undefined} label={t.stop} onStop={() => run("stop", app.id)} />;
};

const Action = ({ app, state, t }: One) => {
  if (app.job) return <Progress {...{ app, state, t }} />;
  if (app.installed) return <Button kind="primary" onClick={() => run("open", app.id)}>{t.open}</Button>;
  return <Button kind="primary" disabled={state.offline} onClick={() => run("install", [app.id])}>{t.install}</Button>;
};

const detail = ({ app, state, t }: One) => {
  const { language } = state.settings;
  const { job } = app;
  if (!job) return app.installed ?? size(app.size, language);
  if (job.phase === "waiting") return t.waiting;
  if (job.phase === "install") return job.total ? t.installing : t.removing;
  return `${size(job.done, language)} / ${size(job.total, language)}`;
};

const ClaudeRow = ({ app, t, named }: One & { named?: boolean }) => {
  const status = app.claude!;
  const problem = app.problem?.startsWith("claude") ? app.problem : undefined;
  const on = status === "on" || status === "restart";
  const hint = problem ? t.problems[problem] : { restart: t.restartFirst, busy: t.connecting, on: "", off: "", error: "" }[status];
  return (
    <Row label={named ? app.name : "Claude"} hint={hint} bad={!!problem} before={named && <Logo app={app} width={26} />}>
      {problem ? (
        <Button onClick={() => run("connect", app.id, true)}>{t.again}</Button>
      ) : (
        status === "restart" && <Button onClick={() => run("restartClaude")}>{t.restart}</Button>
      )}
      <Switch on={on || status === "busy"} disabled={status === "busy" || (!app.installed && !on)} label={`${app.name}, ${t.connection}`} onChange={(next) => run("connect", app.id, next)} />
    </Row>
  );
};

const Empty = ({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) => (
  <div className="empty"><Icon name={icon} /><strong>{title}</strong>{children}</div>
);

const Apps = ({ state, t, onOpen }: Common & { onOpen: (id: string) => void }) => {
  const apps = state.apps.filter((app) => !app.self);
  if (!apps.length) return state.checking ? null : <Empty icon="offline" title={t.noApps}><Button onClick={() => run("check")}>{t.again}</Button></Empty>;
  return (
    <div className={apps.length > 1 ? "grid" : "single"}>
      {apps.map((app) => (
        <div className="card" key={app.id}>
          {apps.length > 1 ? (
            <button type="button" className="look" tabIndex={-1} aria-hidden="true" onClick={() => onOpen(app.id)}><Shot feature={app.features[0]} /></button>
          ) : app.features.length > 0 ? <Tour app={app} t={t} onClick={() => onOpen(app.id)} /> : <div className="look" />}
          <div className="foot">
            <Logo app={app} width={apps.length > 1 ? 40 : 48} />
            <button type="button" className="name" onClick={() => onOpen(app.id)}>
              <strong>{app.name}</strong>
              <small>{app.job ? detail({ app, state, t }) : `${app.category} · ${app.installed ?? app.version}`}</small>
            </button>
            <Action {...{ app, state, t }} />
          </div>
        </div>
      ))}
    </div>
  );
};

const AppPage = ({ app, state, t }: One) => (
  <>
    <div className="head">
      <Logo app={app} width={76} />
      <div className="name"><strong>{app.name}</strong><small>{detail({ app, state, t })}</small></div>
      <Action {...{ app, state, t }} />
    </div>
    {app.installed && !app.job && (app.update || (app.claude && (state.claude.desktop || state.claude.code))) && (
      <div className="group">
        {app.update && (
          <Row label={t.updateRow} hint={`${app.version} · ${size(app.size, state.settings.language)}`}>
            <Button disabled={state.offline} onClick={() => run("install", [app.id])}>{t.update}</Button>
          </Row>
        )}
        {app.claude && (state.claude.desktop || state.claude.code) && <ClaudeRow {...{ app, state, t }} />}
      </div>
    )}
    {app.features.length > 0 && <div className="gallery"><Tour app={app} t={t} /></div>}
  </>
);

const UpdateRow = ({ app, state, t }: One) => {
  const [open, setOpen] = useState(false);
  const from = app.installed ? `${app.installed} → ` : "";
  return (
    <div className="update">
      <Row label={app.name} before={<Logo app={app} width={40} />} hint={app.job ? detail({ app, state, t }) : `${from}${app.version} · ${size(app.size, state.settings.language)}`}>
        {app.notes.length > 0 && (
          <button type="button" className={`icon-button turn ${open ? "open" : ""}`} aria-expanded={open} aria-label={`${app.name}, ${t.whatsNew}`} onClick={() => setOpen(!open)}><Icon name="chevron" /></button>
        )}
        {app.job ? <Progress {...{ app, state, t }} /> : <Button kind="primary" disabled={state.offline} onClick={() => run("install", [app.id])}>{t.update}</Button>}
      </Row>
      {open && <ul className="notes">{app.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
    </div>
  );
};
const waitingUpdates = (state: State) => state.apps.filter((app) => app.update);

const Updates = ({ state, t }: Common) => {
  const apps = waitingUpdates(state);
  if (apps.length) return <div className="group">{apps.map((app) => <UpdateRow key={app.id} {...{ app, state, t }} />)}</div>;
  if (state.offline) return <Empty icon="offline" title={t.offline} />;
  return state.checking ? null : <Empty icon="done" title={t.current} />;
};

const Claude = ({ state, t }: Common) => {
  const { desktop, code } = state.claude;
  if (!desktop && !code) return <Empty icon="claude" title={t.noClaude}><Button onClick={() => run("link", "", "claude")}>{t.getClaude}</Button></Empty>;
  const apps = state.apps.filter((app) => app.claude && (app.installed || app.claude !== "off"));
  return (
    <>
      {apps.length ? <div className="group">{apps.map((app) => <ClaudeRow key={app.id} named {...{ app, state, t }} />)}</div> : <div className="group"><Row label={t.nothing} /></div>}
      <h2 className="label">{t.connectedTo}</h2>
      <div className="group">
        {desktop && <Row label={t.desktop}><Switch on={state.settings.claudeDesktop} label={t.desktop} disabled={!code && state.settings.claudeDesktop} onChange={(claudeDesktop) => run("set", { claudeDesktop })} /></Row>}
        {code && <Row label={t.code}><Switch on={state.settings.claudeCode} label={t.code} disabled={!desktop && state.settings.claudeCode} onChange={(claudeCode) => run("set", { claudeCode })} /></Row>}
      </div>
    </>
  );
};

const LANGUAGES: Record<Language, string> = { tr: "Türkçe", en: "English" };

const SettingsPage = ({ state: { settings, version }, t }: Common) => (
  <>
    <div className="group">
      <Row label={t.checkUpdates} hint={t.daily}><Switch on={settings.check} label={t.checkUpdates} onChange={(check) => run("set", { check })} /></Row>
      <Row label={t.notify}><Switch on={settings.check && settings.notify} disabled={!settings.check} label={t.notify} onChange={(notify) => run("set", { notify })} /></Row>
    </div>
    <div className="group">
      <Row label={t.appearance}>
        <Segmented label={t.appearance} value={settings.appearance} onChange={(appearance) => run("set", { appearance })} choices={(["auto", "light", "dark"] as const).map((value) => ({ value, label: t[value] }))} />
      </Row>
      <Row label={t.language}>
        <Menu className="choice" label={`${t.language}: ${LANGUAGES[settings.language]}`} button={<>{LANGUAGES[settings.language]}<Icon name="updown" /></>}
          items={(Object.keys(LANGUAGES) as Language[]).map((language) => ({ label: LANGUAGES[language], checked: language === settings.language, onSelect: () => run("set", { language }) }))} />
      </Row>
    </div>
    <div className="group"><Row label="Maslyon Desktop"><span className="value">{version}</span></Row></div>
  </>
);

const Remove = ({ app, t, onClose }: { app: AppState; t: Text; onClose: () => void }) => {
  const [everything, setEverything] = useState(false);
  return (
    <Alert title={t.removeAsk(app.name)} icon={<Logo app={app} width={52} />} onClose={onClose}>
      <label className="check"><input type="checkbox" checked={everything} onChange={(event) => setEverything(event.target.checked)} />{t.removeAll}</label>
      <div className="two">
        <Button data-default onClick={onClose}>{t.cancel}</Button>
        <Button kind="danger" onClick={() => (run("remove", app.id, everything), onClose())}>{t.remove}</Button>
      </div>
    </Alert>
  );
};

const Window = ({ state }: { state: State }) => {
  const [page, setPage] = useState<Page>("apps");
  const [opened, setOpened] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [frame, setFrame] = useState({ focused: true, maximized: false });
  const t = texts[state.settings.language];
  const { appearance, language } = state.settings;
  const common = { state, t };

  const go = (next: Page) => (setPage(next), setOpened(undefined));
  useEffect(() => {
    onWindow(setFrame);
    onPage((next) => go(next as Page));
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    if (appearance === "auto") delete document.documentElement.dataset.appearance;
    else document.documentElement.dataset.appearance = appearance;
  }, [appearance, language]);
  useEffect(() => {
    const back = (event: KeyboardEvent) => event.key === "Escape" && !document.querySelector("dialog, .menu") && setOpened(undefined);
    document.addEventListener("keydown", back, true);
    return () => document.removeEventListener("keydown", back, true);
  }, []);

  const app = page === "apps" ? state.apps.find((one) => one.id === opened) : undefined;
  const failed = state.apps.find((one) => one.problem && !one.problem.startsWith("claude"));
  const toRemove = state.apps.find((one) => one.id === removing);
  const updates = waitingUpdates(state);
  const idle = updates.filter((one) => !one.job);

  return (
    <div className={`window ${frame.maximized ? "maximized" : ""} ${frame.focused ? "" : "inactive"}`}>
      <div className="ambient" />
      <div className="side">
        <div className="lights">
          {drawsWindowButtons && (
            <>
              <button type="button" className="close" aria-label={t.close} onClick={() => run("window", "close")}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5" /></svg></button>
              <button type="button" className="minimize" aria-label={t.minimize} onClick={() => run("window", "minimize")}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 6h6" /></svg></button>
              <button type="button" className="maximize" aria-label={t.maximize} onClick={() => run("window", "maximize")}><svg viewBox="0 0 12 12" aria-hidden="true"><path className="filled" d="M3.4 7V3.4H7zM8.6 5v3.6H5z" /></svg></button>
            </>
          )}
        </div>
        <nav>
          {PAGES.map((id) => (
            <button key={id} type="button" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon name={id} />{t[id]}
              {id === "updates" && updates.length > 0 && <span className="badge">{updates.length}</span>}
            </button>
          ))}
        </nav>
      </div>
      <header className={`bar ${app ? "sub" : ""}`}>
        {app && <button type="button" className="icon-button" aria-label={t.back} onClick={() => setOpened(undefined)}><Icon name="back" /></button>}
        <h1>{app ? "" : t[page]}</h1>
        {page === "apps" && !app && state.offline && state.apps.length > 0 && <span className="state"><Icon name="offline" />{t.offline}</span>}
        {app && (
          <Menu label={t.more} button={<Icon name="more" />} items={[
            { label: t.source, onSelect: () => run("link", app.id, "source") },
            { label: t.license, value: app.license },
            ...(app.installed && !app.job ? [{ label: t.removeMenu, onSelect: () => setRemoving(app.id) }] : []),
          ]} />
        )}
        {page === "updates" && idle.length > 1 && <Button kind="primary" disabled={state.offline} onClick={() => run("install", idle.map((one) => one.id))}>{t.updateAll}</Button>}
        {page === "updates" && <Button disabled={state.checking} onClick={() => run("check")}>{t.check}</Button>}
      </header>
      <main className="main" key={app?.id ?? page}>
        {app ? <AppPage app={app} {...common} />
          : page === "apps" ? <Apps {...common} onOpen={setOpened} />
          : page === "claude" ? <Claude {...common} />
          : page === "updates" ? <Updates {...common} />
          : <SettingsPage {...common} />}
      </main>
      {toRemove && <Remove app={toRemove} t={t} onClose={() => setRemoving(undefined)} />}
      {failed && !toRemove && (
        <Alert key={failed.id} title={failed.installed && !failed.update ? t.notRemoved : t.notInstalled} icon={<Logo app={failed} width={52} />} onClose={() => run("dismiss", failed.id)}>
          <span>{t.problems[failed.problem!]}</span>
          <div className="two">
            <Button onClick={() => run("dismiss", failed.id)}>{t.cancel}</Button>
            <Button kind="primary" data-default onClick={() => failed.installed && !failed.update ? (run("dismiss", failed.id), setRemoving(failed.id)) : run("install", [failed.id])}>{t.again}</Button>
          </div>
        </Alert>
      )}
    </div>
  );
};

const Root = () => {
  const [state, setState] = useState<State>();
  useEffect(() => onState(setState), []);
  return state ? <Window state={state} /> : null;
};
createRoot(document.getElementById("root")!).render(<Root />);
