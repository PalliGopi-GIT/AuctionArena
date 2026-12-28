import React, { useState, useEffect, useRef, useContext, createContext } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ClerkProvider,
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
  useUser,
  useClerk,
  useReverification,
} from '@clerk/react';
import {
  ArrowUpRight,
  ArrowRight,
  Plus,
  Users,
  Trophy,
  Radio,
  ShieldCheck,
  Copy,
  X,
  Check,
  Search,
  Clock,
  Pause,
  Play,
  LogOut,
  Download,
} from 'lucide-react';
import {
  Room,
  Settings,
  User,
  money,
  nextBid,
  Player,
  AuctionMode,
  Team,
  teamLogos,
  teamShortName,
  auctionModeLabels,
  auctionModeRules,
  settingsForMode,
} from '../../../packages/shared/src/index';
import './style.css';
import './room-management.css';
import './team-identity.css';
import './accessibility.css';
import './arena-design.css';
import { AuctionHome } from './components/AuctionHome';
import { PlayerStatsPanel } from './components/PlayerStatsPanel';
import { AuctionClock } from './components/AuctionClock';
import { SettingsFields } from './components/SettingsFields';
import { CreateAuctionFields } from './components/CreateAuctionFields';
import { UpcomingPlayers } from './components/UpcomingPlayers';
import { AuctionAnnouncements } from './components/AuctionAnnouncements';
import { clockOffset, connectRoom, isCurrentSnapshot, socketUrl, type Snapshot } from './room-connection';
import { AuctionResults } from './components/AuctionResults';
import { PlayerIcon } from './components/PlayerIcon';
import { RoomMembers } from './components/RoomMembers';
import { BidControl } from './components/BidControl';
import { AccountSettings } from './components/AccountSettings';
import { RoomHistory } from './components/RoomHistory';
import { auctionArenaLocalization } from './auth-branding';
import {
  canDeleteRoom,
  canViewRoom,
  clearInvitationCache,
  syncIdentitySession,
  type RoomSummary,
} from './identity-session';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AuctionPlanPanel, type PlanPreviewView } from './components/AuctionPlanPanel';
import { endAuctionConfirmation } from './end-auction-confirmation';
function safeUser(): User | null {
  try {
    const u = JSON.parse(localStorage.getItem('aa-user') || 'null');
    return u && typeof u.id === 'string' && typeof u.name === 'string' ? u : null;
  } catch {
    return null;
  }
}
const clerkKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const BusyContext = createContext(false);
const Button = ({
  children,
  onClick,
  secondary = false,
  disabled = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) => {
  const isBusy = useContext(BusyContext);
  return (
    <button
      disabled={disabled || isBusy}
      className={secondary ? 'button secondary' : 'button'}
      onClick={onClick}
    >
      {children}
    </button>
  );
};
const TeamCrest = ({ team, size = 'card' }: { team: Team; size?: 'card' | 'row' }) => {
  const logo = teamLogos[team.name];
  const short = teamShortName(team.name);
  return (
    <span
      className={`team-crest team-crest--${size}${logo ? ' has-logo' : ''}`}
      style={{ '--team-color': team.color } as React.CSSProperties}
      aria-hidden="true"
    >
      {logo ? (
        <img className="team-crest-logo" src={logo} alt="" loading="lazy" />
      ) : (
        <b className="team-crest-initials">{short}</b>
      )}
    </span>
  );
};
function App({
  getToken,
  clerkUser,
  identityLoaded = true,
  deleteClerkAccount,
}: {
  getToken?: () => Promise<string | null>;
  clerkUser?: User;
  identityLoaded?: boolean;
  deleteClerkAccount?: () => Promise<void>;
}) {
  const [user, setUser] = useState<User | null>(() => safeUser());
  const [token, setToken] = useState(localStorage.getItem('aa-token') || '');
  const [restoringRoom, setRestoringRoom] = useState(() => new URLSearchParams(location.search).has('room'));
  const [screen, setScreen] = useState('home'),
    [modal, setModal] = useState(''),
    [room, setRoom] = useState<Room | null>(null),
    [rooms, setRooms] = useState<RoomSummary[]>([]);
  const suppressRoomRestore = useRef(false);
  const joiningRoom = useRef<string | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [settings, setSettings] = useState<Settings>(() => settingsForMode('standard')),
    [review, setReview] = useState(false),
    [name, setName] = useState(''),
    [code, setCode] = useState(new URLSearchParams(location.search).get('room') || ''),
    [invite, setInvite] = useState(new URLSearchParams(location.search).get('invite') || ''),
    [joinValue, setJoinValue] = useState(
      new URLSearchParams(location.search).get('room') ||
        new URLSearchParams(location.search).get('invite') ||
        '',
    );
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [connected, setConnected] = useState(false),
    [localAuth, setLocalAuth] = useState(false),
    [tab, setTab] = useState('auction'),
    [search, setSearch] = useState(''),
    [role, setRole] = useState('All roles'),
    [offset, setOffset] = useState(0),
    [editSettings, setEditSettings] = useState<Settings | null>(null),
    [targetMember, setTargetMember] = useState<User | null>(null);
  const roomRef = useRef(room);
  const snapshotRef = useRef<Snapshot | null>(null);
  const deletingRoom = useRef<string | null>(null);
  const [shareLink, setShareLink] = useState<{ url: string; kind: 'invite' | 'results' | 'code' } | null>(
    null,
  );
  const [planPreview, setPlanPreview] = useState<PlanPreviewView | null>(null),
    [planLoading, setPlanLoading] = useState(false);
  const [overviewRoom, setOverviewRoom] = useState<Room | null>(null),
    [overviewPlan, setOverviewPlan] = useState<PlanPreviewView | null>(null),
    [overviewPlanLoading, setOverviewPlanLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RoomSummary | null>(null),
    [deleteConfirm, setDeleteConfirm] = useState(''),
    [deleteBusy, setDeleteBusy] = useState(false),
    [deleteError, setDeleteError] = useState('');
  const overviewPlanRequest = useRef(0),
    deletingAuction = useRef<string | null>(null);
  const planRequest = useRef(0),
    planAuto = useRef('');
  const deniedRooms = useRef(new Set<string>());
  const pendingModal = useRef('');
  const credentialsRef = useRef({ getToken, token });
  credentialsRef.current = { getToken, token };
  const profileRequest = useRef(0);
  const [profileUser, setProfileUser] = useState<User | null>(null);
  const baseWho = clerkKey ? (identityLoaded ? clerkUser : undefined) : user;
  const who = profileUser?.id === baseWho?.id ? profileUser : baseWho;
  const identityRef = useRef(who?.id);
  identityRef.current = who?.id;
  const previousIdentity = useRef(who?.id);
  useEffect(() => {
    if (!identityLoaded) return;
    const changed = syncIdentitySession(sessionStorage, who?.id);
    if (changed || (previousIdentity.current && previousIdentity.current !== who?.id)) {
      suppressRoomRestore.current = false;
      deniedRooms.current.clear();
      roomRef.current = null;
      snapshotRef.current = null;
      setRoom(null);
      setRooms([]);
      setConnected(false);
      setScreen('home');
      setModal('');
      setShareLink(null);
      setError('');
      setNotice('');
      setInvite('');
      setCode('');
      setTargetMember(null);
      setEditSettings(null);
      setTab('auction');
      pendingModal.current = '';
      setOverviewRoom(null);
      setOverviewPlan(null);
      setDeleteTarget(null);
      setDeleteConfirm('');
      setDeleteError('');
      setJoinValue('');
      clearInvitationCache(sessionStorage);
      history.replaceState(null, '', location.pathname);
    }
    previousIdentity.current = who?.id;
  }, [who?.id, identityLoaded]);
  useEffect(() => {
    if (who && pendingModal.current) {
      setModal(pendingModal.current);
      pendingModal.current = '';
    }
  }, [who?.id]);
  async function api(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
    const requestedIdentity = identityRef.current;
    const credentials = credentialsRef.current;
    const t = credentials.getToken ? await credentials.getToken() : credentials.token;
    if (requestedIdentity !== identityRef.current) throw new Error('Account changed. Reopen this action.');
    const sentAt = Date.now();
    const r = await fetch('/api' + path, {
      signal: AbortSignal.timeout(8000),
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Auction-Subject': requestedIdentity || '',
        Authorization: `Bearer ${t || ''}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json();
    if (Number.isFinite(d.serverNow)) d.clockOffset = clockOffset(d.serverNow, sentAt, Date.now());
    if (requestedIdentity !== identityRef.current)
      throw new Error('Account changed. Please reopen the room.');
    if (!r.ok) {
      if (d.room) snapshot(d);
      throw Object.assign(new Error(d.message || d.error || 'The request could not be completed.'), {
        code: d.code,
      });
    }
    return d;
  }
  function snapshot(d: Snapshot) {
    const expected = roomRef.current?.code;
    if (!expected || !isCurrentSnapshot(snapshotRef.current, d, expected)) return;
    snapshotRef.current = d;
    roomRef.current = d.room;
    setRoom(d.room);
    if (Number.isFinite(d.clockOffset)) setOffset(d.clockOffset!);
    setConnected(true);
  }
  function activateRoom(d: Snapshot) {
    deletingRoom.current = null;
    deniedRooms.current.delete(d.room.code);
    snapshotRef.current = null;
    roomRef.current = d.room;
    snapshot(d);
    setTab('auction');
    planAuto.current = '';
    setPlanPreview(null);
  }

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((d) => setLocalAuth(d.localDevAuth))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!who) return;
    const generation = ++profileRequest.current;
    api('/me')
      .then((d) => {
        if (generation !== profileRequest.current) return;
        setRooms(((d.rooms || []) as RoomSummary[]).filter((r) => !deniedRooms.current.has(r.code)));
        setProfileUser(d.user);
      })
      .catch(() => {});
    return () => {
      profileRequest.current++;
    };
  }, [who?.id, screen]);
  /** The global Overview only ever loads a plan for a waiting room this user hosts. */
  useEffect(() => {
    if (screen !== 'home' || !who) {
      overviewPlanRequest.current++;
      setOverviewRoom(null);
      setOverviewPlan(null);
      setOverviewPlanLoading(false);
      return;
    }
    const candidate = rooms.find((r) => (r.hostId === who.id || r.role === 'host') && r.status === 'WAITING');
    if (!candidate) {
      overviewPlanRequest.current++;
      setOverviewRoom(null);
      setOverviewPlan(null);
      setOverviewPlanLoading(false);
      return;
    }
    const generation = ++overviewPlanRequest.current;
    let active = true;
    void (async () => {
      setOverviewPlanLoading(true);
      try {
        const loaded = await api('/rooms/' + candidate.code);
        if (!active || generation !== overviewPlanRequest.current) return;
        setOverviewRoom(loaded.room);
        let plan: PlanPreviewView | null = null;
        try {
          plan = (await api(`/rooms/${candidate.code}/plan`)).plan as PlanPreviewView;
        } catch {
          plan = null;
        }
        if (!active || generation !== overviewPlanRequest.current) return;
        if (plan?.ok) {
          setOverviewPlan(plan);
          return;
        }
        const mode = loaded.room.settings.mode ?? 'standard';
        const generated = await api(`/rooms/${candidate.code}/actions`, {
          id: crypto.randomUUID(),
          expectedVersion: loaded.room.stateVersion ?? loaded.room.version,
          type: 'plan-preview',
          mode,
        });
        if (!active || generation !== overviewPlanRequest.current) return;
        setOverviewRoom(generated.room);
        const fresh = (await api(`/rooms/${candidate.code}/plan`)).plan as PlanPreviewView;
        if (active && generation === overviewPlanRequest.current) setOverviewPlan(fresh);
      } catch {
        if (active && generation === overviewPlanRequest.current) setOverviewPlan(null);
      } finally {
        if (active && generation === overviewPlanRequest.current) setOverviewPlanLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [screen, who?.id, rooms]);
  useEffect(() => {
    if (!room?.code || !who || !canViewRoom(room, who.id)) return;
    return connectRoom({
      code: room.code,
      request: api,
      snapshot,
      connection: setConnected,
      syncClock: setOffset,
      accessLost: (message) => {
        if (deletingRoom.current) return;
        deniedRooms.current.add(room.code);
        roomRef.current = null;
        snapshotRef.current = null;
        setRoom(null);
        setRooms([]);
        setModal('');
        setShareLink(null);
        setTab('auction');
        setScreen('home');
        setError(message);
        history.replaceState(null, '', location.pathname);
      },
      socket: (ticket) =>
        new WebSocket(socketUrl(location.protocol, location.host, room.code), ['ticket.' + ticket]),
    });
  }, [room?.code, who?.id]);
  useEffect(() => {
    if (!who) return;
    let active = true;
    const restoreIdentity = who.id;
    const c = new URLSearchParams(location.search).get('room');
    if (!c) {
      setRestoringRoom(false);
      return;
    }
    api('/rooms/' + c)
      .then((d) => {
        if (!active || suppressRoomRestore.current || (roomRef.current && roomRef.current.code !== c)) return;
        const supplied = new URLSearchParams(location.search).get('invite');
        if (supplied) sessionStorage.setItem('invite-' + c, supplied);
        activateRoom(d);
        setScreen('room');
        history.replaceState(null, '', `?room=${c}`);
      })
      .catch(() => {
        if (
          !active ||
          suppressRoomRestore.current ||
          roomRef.current ||
          joiningRoom.current ||
          identityRef.current !== restoreIdentity
        )
          return;
        const supplied = new URLSearchParams(location.search).get('invite');
        setJoinValue(supplied ? `${location.origin}/?room=${c}&invite=${encodeURIComponent(supplied)}` : c);
        setModal('join');
      })
      .finally(() => {
        if (active) setRestoringRoom(false);
      });
    return () => {
      active = false;
    };
  }, [who?.id]);
  useEffect(() => {
    if (!modal) return;
    const previous = document.activeElement as HTMLElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [!!modal]);
  useEffect(() => {
    if (!modal) return;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]',
        ) || [],
      );
    const initial =
      dialog?.querySelector<HTMLElement>(
        'input:not([type="checkbox"]):not([disabled]),select:not([disabled])',
      ) || dialog?.querySelector<HTMLElement>('#modal-title');
    initial?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setModal('');
      }
      if (e.key === 'Tab') {
        const nodes = focusable(),
          first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            (document.activeElement === initial && initial?.id === 'modal-title'))
        ) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modal, review]);
  useEffect(() => {
    const offline = () => setConnected(false);
    window.addEventListener('offline', offline);
    return () => window.removeEventListener('offline', offline);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const i = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(i);
  }, [notice]);
  useEffect(() => {
    if (!who || !room || room.status !== 'WAITING' || room.hostId !== who.id) {
      planAuto.current = '';
      return;
    }
    if (planAuto.current === room.code) return;
    planAuto.current = room.code;
    void run(async () => {
      setPlanLoading(true);
      try {
        const d = await api(`/rooms/${room.code}/actions`, {
          id: crypto.randomUUID(),
          expectedVersion: roomRef.current?.stateVersion ?? roomRef.current?.version,
          type: 'plan-preview',
          mode: room.settings.mode ?? 'standard',
        });
        if (roomRef.current?.code !== room.code) return;
        snapshot(d);
        const plan = await api(`/rooms/${room.code}/plan`);
        if (
          roomRef.current?.code === room.code &&
          (!room.settings.mode || plan.plan.mode === room.settings.mode)
        )
          setPlanPreview(plan.plan);
      } finally {
        setPlanLoading(false);
      }
    }).catch(() => {
      planAuto.current = '';
    });
  }, [room?.code, room?.status, who?.id]);
  useEffect(() => {
    if (!room || room.status === 'WAITING' || !planPreview) return;
    const position = room.planSummary?.position;
    if (position === undefined) return;
    const nextId = planPreview.poolIds[position];
    if (!nextId) return;
    const next = planPreview.sets.flatMap((set) => set.players).find((player) => player.id === nextId);
    if (next?.image && next.imageStatus === 'bundled') {
      const image = new Image();
      image.src = next.image;
    }
  }, [room?.code, room?.status, room?.planSummary?.position, planPreview?.planVersion]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }
  function open(m: string) {
    setError('');
    setReview(false);
    if (!who && m !== 'login') {
      pendingModal.current = m;
      setModal('login');
      return;
    }
    setModal(m);
  }
  async function action(type: string, extra: object = {}): Promise<boolean> {
    if (!room) return false;
    let ok = false;
    await run(async () => {
      const d = await api(`/rooms/${room.code}/actions`, {
        id: crypto.randomUUID(),
        expectedVersion: roomRef.current?.stateVersion ?? roomRef.current?.version,
        type,
        ...extra,
      });
      if (type === 'leave') {
        roomRef.current = null;
        snapshotRef.current = null;
        setRoom(null);
        setRooms([]);
        setScreen('home');
        setTab('auction');
        history.replaceState(null, '', location.pathname);
        setNotice('You left the room.');
        ok = true;
        return;
      }
      snapshot(d);
      setNotice(type === 'bid' ? '' : type === 'update-settings' ? 'Room rules updated.' : 'Room updated.');
      ok = true;
    });
    return ok;
  }
  async function saveProfile(name: string) {
    profileRequest.current++;
    await run(async () => {
      const d = await api('/me', { displayName: name }, 'PATCH');
      profileRequest.current++;
      setProfileUser(d.user);
      if (!clerkKey) {
        setUser(d.user);
        localStorage.setItem('aa-user', JSON.stringify(d.user));
      }
      setNotice('Display name updated.');
    });
  }
  async function deleteProfile() {
    const expected = identityRef.current;
    setModal('');
    await run(async () => {
      if (clerkKey) {
        if (!deleteClerkAccount) throw new Error('Account deletion is unavailable.');
        await deleteClerkAccount();
      } else {
        await api('/me', { confirmation: 'DELETE MY ACCOUNT' }, 'DELETE');
        setUser(null);
        setToken('');
        localStorage.removeItem('aa-user');
        localStorage.removeItem('aa-token');
      }
      if (expected !== identityRef.current) return;
      setProfileUser(null);
      roomRef.current = null;
      snapshotRef.current = null;
      setRoom(null);
      setRooms([]);
      setScreen('home');
      clearInvitationCache(sessionStorage);
      history.replaceState(null, '', location.pathname);
      setNotice('Account deletion requested. You are signed out.');
    });
  }
  async function enter(c: string) {
    await run(async () => {
      const d = await api('/rooms/' + c);
      activateRoom(d);
      setScreen('room');
      history.replaceState(null, '', `?room=${c}`);
      setModal('');
    });
  }
  async function copy(text: string, kind: 'invite' | 'results' | 'code') {
    const identity = identityRef.current,
      code = roomRef.current?.code;
    const current = () =>
      identity === identityRef.current &&
      code === roomRef.current?.code &&
      !!roomRef.current &&
      canViewRoom(roomRef.current, identity);
    if (!current()) return;
    try {
      await navigator.clipboard.writeText(text);
      if (current()) setNotice('Copied to clipboard.');
    } catch {
      if (current()) {
        setError('');
        setShareLink({ url: text, kind });
        setModal('share');
      }
    }
  }
  async function copyInvite() {
    if (room && !sessionStorage.getItem('invite-' + room.code) && !invite) {
      setError('Invitation token is unavailable in this tab. Use Renew invite to create a new link.');
      return;
    }
    await copy(inviteLink, 'invite');
  }
  async function copyCode() {
    if (room) await copy(room.code, 'code');
  }
  async function copyResults() {
    if (room) await copy(`${location.origin}/?room=${room.code}`, 'results');
  }
  function editRoom() {
    if (!room) return;
    setEditSettings({ ...room.settings });
    setModal('edit');
  }
  function removeMember(member: User) {
    setTargetMember(member);
    setModal('remove');
  }
  async function renewInvite() {
    if (!room) return;
    await run(async () => {
      const d = await api(`/rooms/${room.code}/invite`, {});
      setInvite(d.inviteToken);
      sessionStorage.setItem('invite-' + room.code, d.inviteToken);
      snapshot(d);
      setNotice('Invitation renewed. Previous links no longer work.');
    });
  }

  function parseJoinInput(value: string) {
    const raw = value.trim();
    if (/^https?:\/\//i.test(raw)) {
      try {
        const url = new URL(raw);
        return {
          code: (url.searchParams.get('room') || '').toUpperCase(),
          token: url.searchParams.get('invite') || undefined,
        };
      } catch {
        return { code: '', token: undefined };
      }
    }
    const roomMatch = raw.match(/[?&]room=([^&\s]+)/i);
    if (roomMatch) {
      const tokenMatch = raw.match(/[?&]invite=([^&\s]+)/i);
      return {
        code: decodeURIComponent(roomMatch[1]).toUpperCase(),
        token: tokenMatch ? decodeURIComponent(tokenMatch[1]) : undefined,
      };
    }
    return { code: raw.toUpperCase(), token: undefined };
  }
  function openCreate(mode: AuctionMode = 'standard') {
    setSettings(settingsForMode(mode));
    setReview(false);
    open('create');
  }
  async function chooseOverviewPlanMode(mode: AuctionMode) {
    const target = overviewRoom;
    if (!target || (target.settings.mode && mode !== target.settings.mode)) return;
    await run(async () => {
      setOverviewPlanLoading(true);
      try {
        const type = overviewPlan?.mode === mode ? 'plan-regenerate' : 'plan-preview';
        const d = await api(`/rooms/${target.code}/actions`, {
          id: crypto.randomUUID(),
          expectedVersion: target.stateVersion ?? target.version,
          type,
          mode,
        });
        setOverviewRoom(d.room);
        const fresh = (await api(`/rooms/${target.code}/plan`)).plan as PlanPreviewView;
        setOverviewPlan(fresh);
      } finally {
        setOverviewPlanLoading(false);
      }
    });
  }
  async function regenerateOverviewPlan() {
    const target = overviewRoom;
    if (!target) return;
    await run(async () => {
      setOverviewPlanLoading(true);
      try {
        const d = await api(`/rooms/${target.code}/actions`, {
          id: crypto.randomUUID(),
          expectedVersion: target.stateVersion ?? target.version,
          type: 'plan-regenerate',
          mode: target.settings.mode ?? overviewPlan?.mode ?? 'standard',
        });
        setOverviewRoom(d.room);
        const fresh = (await api(`/rooms/${target.code}/plan`)).plan as PlanPreviewView;
        setOverviewPlan(fresh);
      } finally {
        setOverviewPlanLoading(false);
      }
    });
  }
  async function approveOverviewPlan() {
    const target = overviewRoom;
    if (!target || !overviewPlan) return;
    await run(async () => {
      const d = await api(`/rooms/${target.code}/actions`, {
        id: crypto.randomUUID(),
        expectedVersion: target.stateVersion ?? target.version,
        type: 'plan-approve',
        planVersion: overviewPlan.planVersion,
      });
      activateRoom(d);
      setOverviewRoom(null);
      setOverviewPlan(null);
      setScreen('room');
      history.replaceState(null, '', `?room=${target.code}`);
      setNotice('Auction plan approved. The first lot is open.');
    });
  }
  async function downloadPlan(code: string) {
    await run(async () => {
      const requestedIdentity = identityRef.current;
      const credentials = credentialsRef.current;
      const t = credentials.getToken ? await credentials.getToken() : credentials.token;
      const response = await fetch(`/api/rooms/${code}/plan/export`, {
        signal: AbortSignal.timeout(8000),
        headers: {
          'X-Auction-Subject': requestedIdentity || '',
          Authorization: `Bearer ${t || ''}`,
        },
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(
          (data as { message?: string }).message || 'The auction order could not be downloaded.',
        );
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `auction-order-${code}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    });
  }
  async function confirmDeleteAuction() {
    const target = deleteTarget;
    if (!target || deleteConfirm !== 'DELETE' || deleteBusy || deletingAuction.current) return;
    deletingAuction.current = target.code;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      try {
        await api(`/rooms/${target.code}`, undefined, 'DELETE');
      } catch (e) {
        const reason = (e as { code?: string }).code;
        if (reason === 'DELETION_INCOMPLETE')
          throw new Error(
            'The auction was deleted, but its directory entry could not be removed. Try again to finish cleanup.',
          );
        if (reason !== 'ROOM_NOT_FOUND') throw e;
      }
      setRooms((list) => list.filter((item) => item.code !== target.code));
      if (roomRef.current?.code === target.code) {
        roomRef.current = null;
        snapshotRef.current = null;
        setRoom(null);
        setTab('auction');
        setScreen('home');
        history.replaceState(null, '', location.pathname);
      }
      if (overviewRoom?.code === target.code) {
        setOverviewRoom(null);
        setOverviewPlan(null);
      }
      setDeleteTarget(null);
      setDeleteConfirm('');
      setModal('');
      setNotice('Auction permanently deleted.');
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'The auction could not be deleted. Try again.');
    } finally {
      deletingAuction.current = null;
      setDeleteBusy(false);
    }
  }
  async function saveSettings() {
    if (!room || !editSettings) return;
    const ok = await action('update-settings', { settings: editSettings });
    if (ok) setModal('');
  }
  const searchTerm = search.trim().toLowerCase();
  const visiblePlayers =
    tab === 'players'
      ? (room?.players.filter(
          (p) =>
            (p.name + ' ' + p.country).toLowerCase().includes(searchTerm) &&
            (role === 'All roles' || role === p.role),
        ) ?? [])
      : [];
  const mine = room?.teams.find((t) => t.ownerId === who?.id),
    player = room?.players[room.currentPlayerIndex],
    lead = room?.teams.find((t) => t.id === room.leadingTeamId),
    isHost = room?.hostId === who?.id;
  const inviteLink = room
    ? `${location.origin}/?room=${room.code}&invite=${sessionStorage.getItem('invite-' + room.code) || invite || ''}`
    : '';
  const visibleRooms = rooms.filter((item) => canViewRoom(item, who?.id));
  const hostWaitingRoom = who
    ? rooms.find((item) => (item.hostId === who.id || item.role === 'host') && item.status === 'WAITING')
    : undefined;
  const overviewPlanMode = overviewRoom?.settings.mode ?? overviewPlan?.mode ?? 'standard';
  const planSection = overviewRoom ? (
    <AuctionPlanPanel
      plan={overviewPlan}
      mode={overviewPlanMode}
      loading={overviewPlanLoading}
      disabled={busy}
      modeLocked={!!overviewRoom.settings.mode}
      onSelect={chooseOverviewPlanMode}
      onRegenerate={regenerateOverviewPlan}
      onApprove={approveOverviewPlan}
    />
  ) : (
    <section
      className="panel plan-panel"
      aria-labelledby="overview-plan-title"
      aria-busy={overviewPlanLoading}
    >
      <div className="panel-heading">
        <div>
          <span className="eyebrow">AUCTION PLAN</span>
          <h2 id="overview-plan-title">Your next auction, planned.</h2>
        </div>
        {overviewPlanLoading && <span className="plan-loading">Loading…</span>}
      </div>
      <p className="muted">
        {hostWaitingRoom
          ? 'Preparing the host-approved player order for your waiting room.'
          : who
            ? 'Create an auction or reopen a waiting room to prepare its player order. Only the host can see a room’s plan.'
            : 'Sign in and create an auction to prepare the player order. Plans are private to the room host.'}
      </p>
      {!who ? (
        <Button onClick={() => open('login')}>
          Sign in <ArrowRight size={16} />
        </Button>
      ) : (
        !hostWaitingRoom && (
          <Button onClick={() => openCreate('standard')}>
            Create an auction <Plus size={16} />
          </Button>
        )
      )}
    </section>
  );

  return (
    <BusyContext.Provider value={busy}>
      <div className="app-surface" inert={!!modal}>
        <a
          className="skip-link"
          href="#main-content"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('main-content')?.focus();
          }}
        >
          Skip to main content
        </a>
        <header className="header">
          <button title="Go to overview" className="brand" onClick={() => setScreen('home')}>
            <span aria-hidden="true" className="brand-mark">
              A<span />
            </span>
            Auction<span>Arena</span>
            <i aria-hidden="true">™</i>
          </button>
          <nav aria-label="Primary">
            <button className={screen === 'home' ? 'active' : ''} onClick={() => setScreen('home')}>
              Overview
            </button>
            <button
              className={screen === 'auctions' ? 'active' : ''}
              onClick={() => {
                if (who) setScreen('auctions');
                else open('login');
              }}
            >
              My auctions
            </button>
          </nav>
          <div className="header-actions">
            {who && (
              <button className="text-button" onClick={() => open('account')}>
                Profile
              </button>
            )}
            {clerkKey ? (
              who ? (
                <UserButton />
              ) : (
                <>
                  <SignInButton mode="modal">
                    <button className="text-button">Sign in</button>
                  </SignInButton>
                  <SignUpButton mode="modal">
                    <button className="text-button">Sign up</button>
                  </SignUpButton>
                </>
              )
            ) : who ? (
              <button className="user-pill" onClick={() => setScreen('auctions')}>
                <span>{who.name[0]}</span>
                {who.name}
              </button>
            ) : (
              <button className="text-button" onClick={() => open('login')}>
                Sign in <ArrowUpRight size={15} />
              </button>
            )}
          </div>
        </header>
        <nav className="mobile-nav" aria-label="Primary mobile">
          <button aria-current={screen === 'home' ? 'page' : undefined} onClick={() => setScreen('home')}>
            Overview
          </button>
          <button
            aria-current={screen === 'auctions' ? 'page' : undefined}
            onClick={() => {
              if (who) setScreen('auctions');
              else open('login');
            }}
          >
            My auctions
          </button>
        </nav>
        {screen === 'home' && restoringRoom && who && (
          <main id="main-content" tabIndex={-1} className="workspace">
            <p role="status" className="empty">
              Opening auction...
            </p>
          </main>
        )}
        {screen === 'home' && (!restoringRoom || !who) && (
          <AuctionHome
            busy={busy}
            onCreate={openCreate}
            onJoin={() => {
              setJoinValue(code || invite || '');
              open('join');
            }}
            planSection={planSection}
          />
        )}
        {screen === 'auctions' && (
          <main id="main-content" tabIndex={-1} className="workspace">
            <div className="section-heading">
              <div>
                <span className="eyebrow">WELCOME BACK, {who?.name.toUpperCase()}</span>
                <h1 className="page-title">Your auction nights.</h1>
              </div>
              <Button onClick={() => openCreate('standard')}>
                New auction <Plus size={18} />
              </Button>
            </div>
            <h2 className="sr-only">Your auctions</h2>
            <div className="room-list">
              {visibleRooms.length ? (
                visibleRooms.map((r) => (
                  <article className="room-list-card" key={r.code}>
                    <button type="button" className="room-open" onClick={() => enter(r.code)}>
                      <span className="tag">{r.status}</span>
                      <h3>{r.name}</h3>
                      <p>
                        {r.code} · {r.memberCount ?? r.members?.length ?? 0} members
                      </p>
                      <span>
                        Open arena <ArrowUpRight size={18} />
                      </span>
                    </button>
                    {canDeleteRoom(r, who?.id) && (
                      <button
                        type="button"
                        className="text-button room-delete"
                        onClick={() => {
                          setDeleteTarget(r);
                          setDeleteConfirm('');
                          setDeleteError('');
                          setModal('delete-auction');
                        }}
                      >
                        Delete auction
                      </button>
                    )}
                  </article>
                ))
              ) : (
                <div className="empty">
                  <Trophy />
                  <h3>Your first auction starts here.</h3>
                  <p>Create a room or join your friends with an invite.</p>
                  <Button onClick={() => open('join')}>
                    Join an auction <ArrowRight size={16} />
                  </Button>
                </div>
              )}
            </div>
            {!clerkKey && who && (
              <button
                className="text-button"
                onClick={() => {
                  localStorage.removeItem('aa-user');
                  localStorage.removeItem('aa-token');
                  setUser(null);
                  setToken('');
                  roomRef.current = null;
                  snapshotRef.current = null;
                  setRoom(null);
                  setScreen('home');
                }}
              >
                <LogOut size={16} /> Sign out of local profile
              </button>
            )}
          </main>
        )}
        {screen === 'room' && room && canViewRoom(room, who?.id) && (
          <main id="main-content" tabIndex={-1} className="workspace arena">
            {localAuth && <div className="local-banner">LOCAL DEVELOPMENT BUILD · VIRTUAL MONEY ONLY</div>}
            <div className="arena-heading">
              <div>
                <span className="eyebrow">
                  Private room <span>{room.code}</span>
                </span>
                <h1>{room.name}</h1>
              </div>
              <div className="room-status">
                <span className={connected ? 'live-dot' : 'offline-dot'} />
                {connected ? 'Connected' : 'Reconnecting — bidding disabled'}
                <span className="tag">{room.status}</span>
              </div>
            </div>
            <div className="room-invite-bar" aria-label="Invite your group">
              <div>
                <span className="eyebrow">INVITE YOUR GROUP</span>
                <strong>{room.code}</strong>
                <p>Share the room code or the invitation link. Either one is enough to join.</p>
              </div>
              <div className="invite-actions">
                <button type="button" className="button secondary" onClick={copyCode}>
                  <Copy size={15} /> Copy Code
                </button>
                <button type="button" className="button secondary" onClick={copyInvite}>
                  <Copy size={15} /> Copy Link
                </button>
                {isHost && (
                  <button type="button" className="text-button" onClick={renewInvite}>
                    <Radio size={15} /> Renew invite
                  </button>
                )}
              </div>
            </div>
            <div className="arena-toolbar">
              <nav className="tabs" aria-label="Room sections">
                {['auction', 'squads', 'players', 'members', 'history'].map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => setTab(t)}
                    className={tab === t ? 'selected' : ''}
                  >
                    {t === 'auction' && room.status === 'WAITING'
                      ? 'Lobby'
                      : t === 'players' && ['LIVE', 'PAUSED', 'RESULT'].includes(room.status)
                        ? 'Upcoming players'
                        : t}
                  </button>
                ))}
              </nav>
              <div className="room-toolbar-actions"></div>
            </div>
            {tab === 'auction' && room.status === 'WAITING' && (
              <>
                <div className="lobby-grid">
                  <section className="panel">
                    <div className="panel-heading">
                      <h2>Claim your team</h2>
                      <span>
                        {room.teams.filter((t) => t.ownerId).length}/{room.settings.teamCount} claimed
                      </span>
                    </div>
                    <p className="muted">
                      Choose an available team. Your squad starts with {money(room.settings.budget)}.
                    </p>
                    <div className="teams-grid">
                      {room.teams.map((t) => {
                        const owner = room.members.find((m) => m.id === t.ownerId);
                        return (
                          <button
                            disabled={(!!t.ownerId && t.ownerId !== who?.id) || busy}
                            key={t.id}
                            className={'team-choice ' + (t.ownerId === who?.id ? 'claimed' : '')}
                            onClick={() => action('claim', { teamId: t.id })}
                          >
                            <TeamCrest team={t} />
                            <h3>{t.name}</h3>
                            <p>
                              {owner
                                ? `${owner.name}${owner.id === who?.id ? ' (you)' : ''}`
                                : 'Available to claim'}
                            </p>
                            <span className="tag">
                              {owner
                                ? owner.ready
                                  ? 'READY'
                                  : owner.connected
                                    ? 'CONNECTED'
                                    : 'DISCONNECTED'
                                : 'CLAIM TEAM'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                  <aside className="panel">
                    <h2>Room rules</h2>
                    <div className="rules">
                      <p>
                        Starting purse <b>{money(room.settings.budget)}</b>
                      </p>
                      <p>
                        Squad size{' '}
                        <b>
                          {room.settings.minSquad}–{room.settings.maxSquad} players
                        </b>
                      </p>
                      <p>
                        Overseas limit <b>{room.settings.maxOverseas}</b>
                      </p>
                      <p>
                        Bid timer <b>{Math.max(15, room.settings.timerSeconds)}s</b>
                      </p>
                      <p>
                        Bid increment{' '}
                        <b>
                          {room.bidRule === 'tiered-v1'
                            ? '+10 / +20 / +25 lakh by current bid'
                            : money(room.settings.bidIncrement)}
                        </b>
                      </p>
                      <p>
                        Late bid extension{' '}
                        <b>
                          {room.settings.lateExtension === false ? 'Off' : '10s remaining after a late bid'}
                        </b>
                      </p>
                      <p>
                        Player pool{' '}
                        <b>
                          {isHost
                            ? planPreview?.ok
                              ? `${planPreview.counts.total} ${auctionModeLabels[planPreview.mode]} players`
                              : 'Seeded sample players'
                            : 'Selected by the host'}
                        </b>
                      </p>
                      <p>
                        Host <b>{room.members.find((m) => m.id === room.hostId)?.name}</b>
                      </p>
                    </div>
                    <p className="fine-print">
                      Simulation rules, not official league rules. Private access requires the room code or an
                      invitation link. Keep both within your group.
                    </p>
                    <details className="image-credits">
                      <summary>Image credits</summary>
                      <p>
                        Player photographs were supplied by the room owner. Their license and attribution were
                        not recorded (UNRECORDED); bundled copies are served locally and are never fetched
                        from the internet.
                      </p>
                      <p>
                        Some supplied files are SVG placeholders or are missing; those players use initials
                        avatars. Team logos are supplied by the room owner for the nine franchises with an
                        available file; Rajasthan Royals uses a generated initials crest.
                      </p>
                    </details>
                    <Button secondary onClick={() => action('ready')} disabled={!mine}>
                      {room.members.find((m) => m.id === who?.id)?.ready ? 'Mark not ready' : 'I’m ready'}{' '}
                      <Check size={16} />
                    </Button>
                    {isHost && (
                      <Button
                        onClick={() => action('start')}
                        disabled={
                          room.teams.filter((t) => t.ownerId).length < 2 ||
                          planLoading ||
                          (!!room.settings.mode && !planPreview?.ok)
                        }
                      >
                        {planLoading ? 'Preparing plan…' : 'Start auction'} <Play size={16} />
                      </Button>
                    )}
                    <div className="room-toolbar-actions">
                      {isHost ? (
                        <>
                          <Button secondary onClick={editRoom}>
                            Edit rules
                          </Button>
                          <button className="text-button" onClick={() => setModal('end')}>
                            Close room
                          </button>
                        </>
                      ) : (
                        <button className="text-button" onClick={() => setModal('leave')}>
                          Leave lobby
                        </button>
                      )}
                    </div>
                    <p className="fine-print">
                      At least two claimed teams are required.{' '}
                      {planPreview?.ok
                        ? 'Starting approves the current plan preview and locks the order. '
                        : ''}
                      The auction pauses if the host loses connection.
                    </p>
                  </aside>
                </div>
              </>
            )}
            {tab === 'auction' && room.status !== 'WAITING' && (
              <>
                {room.status === 'COMPLETED' || room.status === 'CLOSED' ? (
                  <AuctionResults
                    room={room}
                    onSquads={() => setTab('squads')}
                    onHistory={() => setTab('history')}
                    onCreate={() => openCreate('standard')}
                    onCopyLink={copyResults}
                  />
                ) : (
                  <>
                    {room.planSummary && (
                      <div className="current-set-banner" role="status">
                        <span className="eyebrow">CURRENT AUCTION SET</span>
                        <strong>{room.planSummary.setName}</strong>
                        <span>
                          Set {room.planSummary.setIndex + 1} of {room.planSummary.setCount} ·{' '}
                          {room.planSummary.remaining} players remaining
                        </span>
                      </div>
                    )}
                    <div className="auction-grid">
                      <section className="panel current-player">
                        <div className="panel-heading">
                          <span className="eyebrow">
                            {room.recallSummary?.status === 'active'
                              ? `RECALL LOT ${room.recallSummary.position} / ${room.recallSummary.total}`
                              : `LOT ${room.planSummary?.position ?? room.currentPlayerIndex + 1} / ${room.planSummary?.total ?? room.players.length}`}
                          </span>
                          <span className="tag">
                            {room.status === 'RESULT'
                              ? player?.status.toUpperCase()
                              : room.status === 'PAUSED'
                                ? 'PAUSED'
                                : 'BIDDING OPEN'}
                          </span>
                        </div>
                        {player &&
                          (room.status === 'RESULT' ? (
                            <div className={'lot-result ' + (lead ? 'sold' : 'unsold')} role="status">
                              <PlayerIcon p={player} eager />
                              <div className="lot-result-copy">
                                <span className="eyebrow">{lead ? 'SOLD' : 'UNSOLD'}</span>
                                <h2>{player.name}</h2>
                                <p>
                                  {player.role} · {player.country} · {player.overseas ? 'Overseas' : 'Indian'}
                                </p>
                                {lead ? (
                                  <p className="lot-winner">
                                    <TeamCrest team={lead} /> {lead.name}
                                  </p>
                                ) : (
                                  <p className="lot-winner">No team placed a winning bid.</p>
                                )}
                                <span className="label">{lead ? 'FINAL PRICE' : 'BASE PRICE'}</span>
                                <h3>{lead ? money(room.currentBid) : money(player.basePrice)}</h3>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="live-player-layout">
                                <PlayerIcon p={player} eager />
                                <div>
                                  <span className="label">
                                    {player.country} · {player.overseas ? 'OVERSEAS' : 'LOCAL'}
                                  </span>
                                  <h2>{player.name}</h2>
                                  <span className="tag">{player.role}</span>
                                  <p>
                                    {[player.battingStyle, player.bowlingStyle]
                                      .filter((style) => style && style !== 'None')
                                      .join(' · ')}
                                  </p>
                                  <span className="label">BASE PRICE</span>
                                  <h3>{money(player.basePrice)}</h3>
                                </div>
                              </div>
                              <PlayerStatsPanel
                                playerId={player.id}
                                role={player.role}
                                variant="live"
                                caption={player.name}
                              />
                            </>
                          ))}
                      </section>
                      <aside className="panel bid-panel">
                        <div className="panel-heading">
                          <span className="eyebrow">
                            {room.status === 'RESULT' ? 'Confirmed result' : 'Bid desk'}
                          </span>
                          <Clock size={18} />
                        </div>
                        <AuctionClock room={room} offset={offset} />
                        <span className="label">
                          {room.status === 'RESULT' ? 'FINAL PRICE' : 'CURRENT HIGHEST BID'}
                        </span>
                        <h2 className="bid-amount">
                          {room.status === 'RESULT' && !lead
                            ? 'Unsold'
                            : lead
                              ? money(room.currentBid)
                              : 'No bid yet'}
                        </h2>
                        <p className="leading">
                          {lead ? (
                            <>
                              <TeamCrest team={lead} /> {lead.name} ·{' '}
                              {room.status === 'RESULT' ? 'WINNER' : 'LEADING'}
                            </>
                          ) : room.status === 'RESULT' ? (
                            'No accepted bids.'
                          ) : (
                            'Bidding opens at ' + money(player?.basePrice ?? 0)
                          )}
                        </p>
                        {room.status === 'PAUSED' && (
                          <p className="fine-print">{room.pauseReason || 'The host paused the auction.'}</p>
                        )}
                        {room.recallSummary?.status === 'offered' && !isHost && (
                          <p className="fine-print">
                            Waiting for the host to start recall or finish the auction.
                          </p>
                        )}
                        {(room.status === 'LIVE' || room.status === 'PAUSED') && mine && (
                          <div className="bid-context">
                            <span>
                              <small>NEXT VALID BID</small>
                              <b>{money(nextBid(room))}</b>
                            </span>
                            <span>
                              <small>PURSE AFTER THIS BID</small>
                              <b>
                                {mine.budget >= nextBid(room)
                                  ? money(mine.budget - nextBid(room))
                                  : 'Not enough purse'}
                              </b>
                            </span>
                          </div>
                        )}
                        <BidControl
                          room={room}
                          userId={who?.id}
                          connected={connected}
                          serverOffset={offset}
                          busy={busy}
                          onBid={() => action('bid', { amount: nextBid(room), playerId: player?.id })}
                        />
                      </aside>
                      <section className="panel team-summary">
                        <div className="panel-heading">
                          <h3>{mine?.name || 'Watching the arena'}</h3>
                          <button className="text-button" onClick={() => setTab('squads')}>
                            View squad <ArrowUpRight size={15} />
                          </button>
                        </div>
                        {mine ? (
                          <div className="summary-numbers">
                            <span>
                              <small>REMAINING PURSE</small>
                              <b>{money(mine?.budget || 0)}</b>
                            </span>
                            <span>
                              <small>PLAYERS BOUGHT</small>
                              <b>
                                {mine?.squad.length || 0}
                                <em> / {room.settings.maxSquad}</em>
                              </b>
                            </span>
                            <span>
                              <small>AMOUNT SPENT</small>
                              <b>{money(mine ? room.settings.budget - mine.budget : 0)}</b>
                            </span>
                          </div>
                        ) : (
                          <p className="muted">
                            Spectator view. Open squads to follow each team’s purse and signings.
                          </p>
                        )}
                      </section>
                      <section className="panel activity">
                        <h3>From the auction floor</h3>
                        {room.history
                          .slice(-4)
                          .reverse()
                          .map((e) => (
                            <p key={e.id}>
                              <span>
                                {new Date(e.at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {e.text}
                            </p>
                          ))}
                      </section>
                    </div>
                  </>
                )}
                {isHost && room.status !== 'COMPLETED' && room.status !== 'CLOSED' && (
                  <div className="host-controls">
                    <span>
                      <ShieldCheck size={17} /> HOST CONTROLS
                    </span>
                    {room.status === 'LIVE' && (
                      <Button secondary onClick={() => action('pause')}>
                        <Pause size={15} /> Pause
                      </Button>
                    )}
                    {room.status === 'PAUSED' && (
                      <Button secondary onClick={() => action('resume')}>
                        <Play size={15} /> Resume
                      </Button>
                    )}
                    {room.status === 'RESULT' && room.recallSummary?.status === 'offered' && (
                      <>
                        <p className="fine-print">
                          The initial order is complete. Recall eligible unsold players once, or finish with
                          the current results.
                        </p>
                        <Button onClick={() => action('start-recall')}>Start unsold recall</Button>
                      </>
                    )}
                    {room.status === 'RESULT' && (
                      <Button secondary onClick={() => action('next')}>
                        {room.recallSummary?.status === 'offered' ? 'Finish auction' : 'Next player'}{' '}
                        <ArrowRight size={15} />
                      </Button>
                    )}
                    {room.planSummary && (
                      <Button secondary onClick={() => downloadPlan(room.code)}>
                        <Download size={15} /> Download CSV
                      </Button>
                    )}
                    <button className="text-button" onClick={() => setModal('end')}>
                      End auction
                    </button>
                  </div>
                )}
              </>
            )}
            {tab === 'squads' && (
              <div className="squad-grid">
                {room.teams.map((t) => (
                  <section className="panel" key={t.id}>
                    <div className="panel-heading">
                      <h2 className="squad-team-title">
                        <TeamCrest team={t} />
                        {t.name}
                      </h2>
                      <span className="tag">{t.squad.length} PLAYERS</span>
                    </div>
                    <p className="muted">
                      {room.members.find((m) => m.id === t.ownerId)?.name || 'Unclaimed'} ·{' '}
                      {room.members.find((m) => m.id === t.ownerId)?.connected ? 'Connected' : 'Disconnected'}
                    </p>
                    <meter
                      className="purse-meter"
                      aria-label={t.name + ' remaining budget'}
                      min={0}
                      max={room.settings.budget}
                      value={t.budget}
                    />
                    <div className="budget-line">
                      <span>
                        Remaining <b>{money(t.budget)}</b>
                      </span>
                      <span>
                        Spent <b>{money(room.settings.budget - t.budget)}</b>
                      </span>
                    </div>
                    {t.squad.length ? (
                      t.squad.map((s) => {
                        const p = room.players.find((p) => p.id === s.playerId)!;
                        return (
                          <div className="squad-player" key={s.playerId}>
                            <div className="player-with-art">
                              {p && <PlayerIcon p={p} compact />}
                              <div>
                                <b>{p?.name ?? 'Player details unavailable'}</b>
                                <small>{p ? `${p.role} · ${p.country}` : s.playerId}</small>
                              </div>
                            </div>
                            <strong>{money(s.price)}</strong>
                          </div>
                        );
                      })
                    ) : (
                      <div className="empty small">No players signed yet.</div>
                    )}
                    <p className="fine-print">
                      {t.squad.length < room.settings.minSquad
                        ? `Minimum squad not met: ${room.settings.minSquad - t.squad.length} more required.`
                        : 'Minimum squad requirement met.'}{' '}
                      {room.settings.maxSquad - t.squad.length} slots remaining.
                    </p>
                  </section>
                ))}
              </div>
            )}
            {tab === 'members' && who && (
              <RoomMembers
                room={room}
                user={who}
                disabled={busy}
                onEdit={editRoom}
                onLeave={() => setModal('leave')}
                onClose={() => setModal('end')}
                onRemove={removeMember}
              />
            )}
            {tab === 'players' &&
              (['LIVE', 'PAUSED', 'RESULT'].includes(room.status) ? (
                <UpcomingPlayers room={room} />
              ) : (
                <>
                  <h2 className="sr-only">Player pool</h2>
                  <div className="filter-row">
                    <div className="search">
                      <Search size={18} />
                      <input
                        type="search"
                        aria-label="Search player or country"
                        placeholder="Search player or country…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </div>
                    <select aria-label="Filter role" value={role} onChange={(e) => setRole(e.target.value)}>
                      {['All roles', 'Batter', 'Bowler', 'All-rounder', 'Wicketkeeper'].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                    <span className="fine-print">
                      {room.players.some((player) => !player.isSample)
                        ? 'IPL catalog player pool.'
                        : 'Legacy sample pool for this historical room.'}
                    </span>
                  </div>
                  <div className="player-grid">
                    {visiblePlayers.map((p) => (
                      <div className="panel player-tile" key={p.id}>
                        <PlayerIcon p={p} compact />
                        <span className="tag">{p.status.toUpperCase()}</span>
                        <h3>{p.name}</h3>
                        <p>
                          {p.country} · {p.role}
                        </p>
                        <span className="label">{p.status === 'sold' ? 'SOLD FOR' : 'BASE PRICE'}</span>
                        <b>{money(p.soldPrice || p.basePrice)}</b>
                        <PlayerStatsPanel playerId={p.id} role={p.role} />
                      </div>
                    ))}
                  </div>
                  {!visiblePlayers.length && (
                    <p className="empty" role="status">
                      No players match these filters.
                    </p>
                  )}
                </>
              ))}
            {tab === 'history' && (
              <RoomHistory
                key={room.code + ':' + who?.id}
                room={room}
                request={api}
                revision={historyRevision}
              />
            )}
          </main>
        )}
        <footer>
          <button title="Go to overview" className="brand" onClick={() => setScreen('home')}>
            <span aria-hidden="true" className="brand-mark">
              A
            </span>
            Auction<span>Arena</span>
          </button>
          <p>Made for the game. Built for your people.</p>
          <span>Virtual money only · Unofficial IPL simulation</span>
        </footer>
      </div>
      <AuctionAnnouncements
        room={screen === 'room' && !modal && room && canViewRoom(room, who?.id) ? room : null}
        connected={connected}
        offset={offset}
      />
      {error && (
        <div className="toast error" role="alert">
          <span>{error}</span>
          <button aria-label="Dismiss error" onClick={() => setError('')}>
            <X size={18} />
          </button>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={18} />
          {notice}
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal('');
          }}
        >
          <section
            className="modal"
            data-purpose={modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <button className="modal-close" aria-label="Close dialog" onClick={() => setModal('')}>
              <X />
            </button>
            <h2 id="modal-title" tabIndex={-1}>
              {modal === 'account'
                ? 'Your profile.'
                : modal === 'share'
                  ? shareLink?.kind === 'results'
                    ? 'Copy results link'
                    : shareLink?.kind === 'code'
                      ? 'Copy room code'
                      : 'Copy invitation'
                  : modal === 'login'
                    ? 'Take your seat.'
                    : modal === 'create'
                      ? review
                        ? 'Your arena, at a glance.'
                        : 'Make it your arena.'
                      : modal === 'edit'
                        ? 'Edit room rules.'
                        : modal === 'remove'
                          ? `Remove ${targetMember?.name ?? 'participant'}?`
                          : modal === 'leave'
                            ? 'Leave this lobby?'
                            : modal === 'end'
                              ? room?.status === 'WAITING'
                                ? 'Close this room?'
                                : 'End this auction?'
                              : modal === 'delete-auction'
                                ? 'Delete this auction?'
                                : 'Step into the arena.'}
            </h2>
            {modal === 'account' && who && (
              <AccountSettings
                key={who.id}
                user={who}
                busy={busy}
                onSave={saveProfile}
                onDelete={deleteProfile}
              />
            )}
            {modal === 'share' && shareLink && room && canViewRoom(room, who?.id) && (
              <>
                <p id="share-help">
                  Clipboard access is unavailable. Select the link, then copy it using your keyboard or your
                  device's copy menu.
                </p>
                <label>
                  {shareLink.kind === 'results'
                    ? 'Results link'
                    : shareLink.kind === 'code'
                      ? 'Room code'
                      : 'Invitation link'}
                  <input
                    readOnly
                    value={shareLink.url}
                    aria-describedby="share-help"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </label>
                <button
                  type="button"
                  className="button secondary"
                  onClick={(e) => {
                    const input = e.currentTarget.parentElement?.querySelector('input');
                    input?.focus();
                    input?.select();
                  }}
                >
                  Select link
                </button>
                <Button onClick={() => setModal('')}>Done</Button>
                <p className="fine-print">
                  {shareLink.kind === 'results'
                    ? 'Only existing room members with access can open these results.'
                    : shareLink.kind === 'code'
                      ? 'Anyone with this code can join while the room is waiting and has space.'
                      : 'Keep this invitation within your group. The host can renew it to replace this link.'}
                </p>
              </>
            )}
            {modal === 'login' &&
              (clerkKey ? (
                <>
                  <p>Sign in to keep your rooms and squads connected to your account.</p>
                  <SignInButton mode="modal">
                    <button className="button">Sign in</button>
                  </SignInButton>
                  <SignUpButton mode="modal">
                    <button className="button secondary">Create account</button>
                  </SignUpButton>
                </>
              ) : (
                <>
                  <p>
                    {localAuth
                      ? 'Local development profile. This is a test identity on this device, not a production account.'
                      : 'Account sign-in requires Clerk configuration. You can still explore the product preview.'}
                  </p>
                  {localAuth && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(async () => {
                          const d = await api('/dev/session', { name });
                          setToken(d.token);
                          setUser(d.user);
                          localStorage.setItem('aa-token', d.token);
                          localStorage.setItem('aa-user', JSON.stringify(d.user));
                          setModal(pendingModal.current || (code ? 'join' : ''));
                          pendingModal.current = '';
                          setNotice('Local profile created. Welcome to the arena.');
                        });
                      }}
                    >
                      <label>
                        Display name
                        <input
                          autoFocus
                          required
                          minLength={2}
                          maxLength={30}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="What should we call you?"
                        />
                      </label>
                      <button className="button" disabled={busy}>
                        Continue locally <ArrowRight size={18} />
                      </button>
                    </form>
                  )}
                </>
              ))}
            {modal === 'create' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!review) {
                    setReview(true);
                    return;
                  }
                  run(async () => {
                    const d = await api('/rooms', settings);
                    activateRoom(d);
                    setInvite(d.inviteToken);
                    sessionStorage.setItem('invite-' + d.room.code, d.inviteToken);
                    setModal('');
                    setScreen('room');
                    history.replaceState(null, '', `?room=${d.room.code}`);
                    setTab('auction');
                  });
                }}
              >
                {review ? (
                  <>
                    <div className="rules">
                      <p>
                        Mode <b>{settings.mode ? auctionModeLabels[settings.mode] : 'Custom'}</b>
                      </p>
                      <p>
                        Room <b>{settings.name}</b>
                      </p>
                      <p>
                        Private teams <b>{settings.teamCount}</b>
                      </p>
                      <p>
                        Starting purse <b>{money(settings.budget)}</b>
                      </p>
                      <p>
                        Squad{' '}
                        <b>
                          {settings.minSquad === settings.maxSquad
                            ? `${settings.minSquad} players`
                            : `${settings.minSquad}–${settings.maxSquad} players`}
                        </b>
                      </p>
                      <p>
                        Nationality{' '}
                        <b>
                          {settings.mode
                            ? `at least ${auctionModeRules[settings.mode].minIndian} Indian · max ${settings.maxOverseas} overseas`
                            : `max ${settings.maxOverseas} overseas`}
                        </b>
                      </p>
                      <p>
                        Timer <b>{settings.timerSeconds}s</b>
                      </p>
                      <p>
                        Late extension{' '}
                        <b>{settings.lateExtension === false ? 'Off' : 'Reset to 10s after each late bid'}</b>
                      </p>
                    </div>
                    <button type="button" className="text-button" onClick={() => setReview(false)}>
                      ← Edit settings
                    </button>
                  </>
                ) : (
                  <>
                    <CreateAuctionFields settings={settings} setSettings={setSettings} />
                  </>
                )}
                <p className="fine-print">
                  Private room · Mode rules are fixed at creation · Seeded catalog player pool · Simulation
                  rules.
                  <br />1 crore = 100 lakhs. No real money is involved.
                </p>
                <button className="button" disabled={busy}>
                  {review ? 'Create private auction' : 'Review settings'} <ArrowRight size={18} />
                </button>
              </form>
            )}
            {modal === 'edit' && editSettings && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveSettings();
                }}
              >
                <SettingsFields
                  settings={editSettings}
                  setSettings={setEditSettings}
                  legacy={room?.bidRule !== 'tiered-v1'}
                />
                <p className="fine-print">
                  Rules can only change before the auction starts. Claimed teams are preserved and readiness
                  resets.
                </p>
                <button className="button" disabled={busy}>
                  Save room rules <Check size={18} />
                </button>
              </form>
            )}
            {modal === 'remove' && targetMember && (
              <>
                <p>
                  Remove and block <b>{targetMember.name}</b>? They lose access immediately. In the lobby
                  their team is released; accepted auction results are preserved.
                </p>
                <Button
                  onClick={async () => {
                    if (!targetMember) return;
                    const ok = await action('remove-member', { memberId: targetMember.id });
                    if (ok) {
                      setTargetMember(null);
                      setModal('');
                    }
                  }}
                >
                  Remove participant
                </Button>
                <Button secondary onClick={() => setModal('')}>
                  Cancel
                </Button>
              </>
            )}
            {modal === 'leave' && (
              <>
                <p>
                  Leave this lobby? Your claimed team is released. You can rejoin with a valid invitation
                  before the auction starts.
                </p>
                <Button
                  onClick={async () => {
                    const ok = await action('leave');
                    if (ok) setModal('');
                  }}
                >
                  Leave lobby
                </Button>
                <Button secondary onClick={() => setModal('')}>
                  Stay
                </Button>
              </>
            )}
            {modal === 'join' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    const parsed = parseJoinInput(joinValue);
                    if (!parsed.code || !/^[A-Z0-9]{4,12}$/.test(parsed.code))
                      throw new Error('Enter a valid room code or invitation link.');
                    joiningRoom.current = parsed.code;
                    let d: Snapshot;
                    try {
                      d = await api(
                        '/rooms/' + parsed.code + '/join',
                        parsed.token ? { inviteToken: parsed.token } : {},
                      );
                    } finally {
                      joiningRoom.current = null;
                    }
                    activateRoom(d);
                    setCode(parsed.code);
                    setInvite(parsed.token || '');
                    if (parsed.token) sessionStorage.setItem('invite-' + parsed.code, parsed.token);
                    setScreen('room');
                    history.replaceState(
                      null,
                      '',
                      `?room=${parsed.code}${parsed.token ? `&invite=${encodeURIComponent(parsed.token)}` : ''}`,
                    );
                    setTab('auction');
                    setModal('');
                    setJoinValue('');
                    setNotice('You joined the arena.');
                  });
                }}
              >
                <p>
                  Enter the room code on its own, or paste the host’s invitation link. You never need both.
                </p>
                <label>
                  Room code or invitation link
                  <input
                    required
                    autoFocus
                    value={joinValue}
                    onChange={(e) => setJoinValue(e.target.value)}
                    placeholder="e.g. A1B2C3 or https://…/?room=A1B2C3&invite=…"
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                </label>
                <button className="button" disabled={busy}>
                  Join private auction <ArrowRight size={18} />
                </button>
              </form>
            )}
            {modal === 'end' && (
              <>
                <p>{room ? endAuctionConfirmation(room) : ''}</p>
                <Button
                  onClick={async () => {
                    const ok = await action('end');
                    if (ok) setModal('');
                  }}
                >
                  {room?.status === 'WAITING' ? 'Close room' : 'End auction'}
                </Button>
                <Button secondary onClick={() => setModal('')}>
                  {room?.status === 'WAITING' ? 'Keep room open' : 'Keep playing'}
                </Button>
              </>
            )}
            {modal === 'delete-auction' && deleteTarget && (
              <>
                <p className="confirm-copy">
                  This permanently deletes <b>{deleteTarget.name}</b> ({deleteTarget.code}) and every record
                  in it: bids, teams, budgets, invitations and auction history. Other participants lose access
                  immediately. <b>This cannot be undone.</b>
                </p>
                <label>
                  Type DELETE to confirm
                  <input
                    autoFocus
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    placeholder="DELETE"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
                {deleteError && (
                  <p className="form-error" role="alert">
                    {deleteError}
                  </p>
                )}
                <button
                  className="button danger"
                  disabled={deleteConfirm !== 'DELETE' || deleteBusy}
                  onClick={() => void confirmDeleteAuction()}
                >
                  {deleteBusy ? 'Deleting…' : 'Delete auction permanently'}
                </button>
                <Button
                  secondary
                  onClick={() => {
                    setDeleteTarget(null);
                    setDeleteConfirm('');
                    setDeleteError('');
                    setModal('');
                  }}
                >
                  Keep auction
                </Button>
              </>
            )}
          </section>
        </div>
      )}
      {screen === 'room' && (!room || !canViewRoom(room, who?.id)) && (
        <main id="main-content" tabIndex={-1} className="workspace">
          <div className="panel">
            <span className="eyebrow">ARENA UNAVAILABLE</span>
            <h1 className="page-title">That arena is not open to this account.</h1>
            <p className="muted">
              The room may have closed, or your access changed. Return to your auctions and reopen it.
            </p>
            <Button
              onClick={() => {
                setScreen('home');
                setModal('');
                setTab('auction');
                history.replaceState(null, '', location.pathname);
              }}
            >
              Back to my auctions
            </Button>
          </div>
        </main>
      )}
    </BusyContext.Provider>
  );
}
function ClerkApp() {
  const { getToken } = useAuth();
  const { user, isLoaded } = useUser();
  const clerk = useClerk();
  const remove = useReverification(async (expectedSubject: string) => {
    const token = await getToken({ skipCache: true });
    const response = await fetch('/api/me', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'X-Auction-Subject': expectedSubject,
        Authorization: `Bearer ${token || ''}`,
      },
      body: JSON.stringify({ confirmation: 'DELETE MY ACCOUNT' }),
    });
    const data = await response.json();
    if (!response.ok && !data.clerk_error)
      throw new Error(data.message || 'Account deletion could not be confirmed.');
    return data;
  });
  const deleteAccount = async () => {
    if (!user) throw new Error('Sign in again before deleting your account.');
    const subject = user.id,
      sessionId = clerk.session?.id;
    const result = await remove(subject);
    if (!result?.accepted) throw new Error('Account deletion was not confirmed.');
    if (sessionId) await clerk.signOut({ sessionId });
  };
  return (
    <App
      getToken={getToken}
      identityLoaded={isLoaded}
      deleteClerkAccount={deleteAccount}
      clerkUser={user ? { id: user.id, name: user.fullName || user.firstName || 'Captain' } : undefined}
    />
  );
}
createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    {clerkKey ? (
      <ClerkProvider publishableKey={clerkKey} localization={auctionArenaLocalization}>
        <ClerkApp />
      </ClerkProvider>
    ) : import.meta.env.PROD ? (
      <main id="main-content" className="workspace" tabIndex={-1} role="alert">
        <div className="panel">
          <span className="eyebrow">SIGN-IN CONFIGURATION</span>
          <h1 className="page-title">Clerk is not configured for this build.</h1>
          <p className="muted">
            This production build was created without <code>VITE_CLERK_PUBLISHABLE_KEY</code>, so the real
            sign-in experience is unavailable. Local test identities are intentionally excluded from
            production builds. Rebuild with the Clerk publishable key set, then reload.
          </p>
        </div>
      </main>
    ) : (
      <App />
    )}
  </AppErrorBoundary>,
);
