import { createContext, useContext, useState, useEffect, useMemo, type ReactNode } from 'react';
import { supabase, fetchProfile, fetchTeamRole, fetchMyTeams, clearCache, type Profile, type TeamRoleInfo, type TeamInfo } from '@/lib/supabase';

export interface AccountInfo extends TeamInfo {
  is_self: boolean;
}

interface AuthContextValue {
  session: import('@supabase/supabase-js').Session | null;
  profile: Profile | null;
  teamRole: TeamRoleInfo | null;
  teams: TeamInfo[];
  accounts: AccountInfo[];
  activeOwnerIds: string[] | null;
  setActiveOwnerIds: (ids: string[] | null) => void;
  toggleActiveOwner: (id: string) => void;
  visibleOwnerIds: string[];
  loading: boolean;
  isPasswordRecovery: boolean;
  emailConfirmed: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearPasswordRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthContextValue['session']>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [teamRole, setTeamRole] = useState<TeamRoleInfo | null>(null);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [activeOwnerIds, setActiveOwnerIdsState] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, sess) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      setSession(sess);
      if (!sess) {
        setProfile(null);
        setTeamRole(null);
        setTeams([]);
        setActiveOwnerIdsState(null);
        clearCache();
      }
      setLoading(false);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    if (isPasswordRecovery) return;
    setLoading(true);
    (async () => {
      const [p, tr, tms] = await Promise.all([fetchProfile(), fetchTeamRole(), fetchMyTeams()]);
      setProfile(p);
      setTeamRole(tr);
      setTeams(tms);
      setActiveOwnerIdsState((cur) => {
        if (tms.length === 0) return null;
        return cur && cur.every((id) => tms.some((tm) => tm.owner_id === id) || id === profile?.id) ? cur : null;
      });
      setLoading(false);
    })();
  }, [session, isPasswordRecovery]);

  // Host filtering: null = all my accounts at once (own + hosts), otherwise one owner id.
  // The signed-in user's OWN account is always part of the list: someone can be an
  // owner of their own properties AND a host for other owners at the same time.
  const accounts = useMemo<AccountInfo[]>(() => {
    const list: AccountInfo[] = [];
    if (profile) {
      list.push({
        owner_id: profile.id,
        owner_email: profile.email,
        owner_name: profile.full_name,
        role: 'owner',
        is_self: true,
      });
    }
    for (const tm of teams) {
      if (profile && tm.owner_id === profile.id) continue;
      list.push({ ...tm, is_self: false });
    }
    return list;
  }, [profile, teams]);

  const visibleOwnerIds = useMemo(
    () => (activeOwnerIds && activeOwnerIds.length > 0 ? activeOwnerIds : accounts.map((a) => a.owner_id)),
    [activeOwnerIds, accounts]
  );

  const setActiveOwnerIds = (ids: string[] | null) => {
    setActiveOwnerIdsState(ids);
    if (ids && ids.length > 0) {
      localStorage.setItem('active_owner_ids', JSON.stringify(ids));
    } else {
      localStorage.removeItem('active_owner_ids');
    }
  };

  const toggleActiveOwner = (id: string) => {
    const base = activeOwnerIds ?? accounts.map((a) => a.owner_id);
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    setActiveOwnerIds(next.length === 0 || next.length === accounts.length ? null : next);
  };

  // Restore last selected owners on sign-in (multi-account convenience).
  useEffect(() => {
    if (!session || accounts.length === 0) return;
    try {
      const saved = localStorage.getItem('active_owner_ids');
      const parsed = saved ? (JSON.parse(saved) as string[]) : null;
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((id) => accounts.some((a) => a.owner_id === id))) {
        setActiveOwnerIdsState(parsed);
      }
    } catch {
      // ignore malformed saved state
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, accounts.length > 0]);

  const signOut = async () => {
    setProfile(null);
    setTeamRole(null);
    setTeams([]);
    setActiveOwnerIdsState(null);
    clearCache();
    await supabase.auth.signOut({ scope: 'global' });
    setSession(null);
    setIsPasswordRecovery(false);
    setLoading(false);
  };

  const refreshProfile = async () => {
    const [p, tr, tms] = await Promise.all([fetchProfile(), fetchTeamRole(), fetchMyTeams()]);
    setProfile(p);
    setTeamRole(tr);
    setTeams(tms);
    setActiveOwnerIdsState((cur) => {
      if (tms.length === 0) return null;
      return cur && cur.every((id) => tms.some((tm) => tm.owner_id === id) || id === profile?.id) ? cur : null;
    });
  };

  const clearPasswordRecovery = () => setIsPasswordRecovery(false);

  return (
    <AuthContext.Provider value={{ session, profile, teamRole, teams, accounts, activeOwnerIds, setActiveOwnerIds, toggleActiveOwner, visibleOwnerIds, loading, isPasswordRecovery, emailConfirmed: true, signOut, refreshProfile, clearPasswordRecovery }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
