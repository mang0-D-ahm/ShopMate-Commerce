"use client";

import * as React from "react";
import { DEMO_CREDENTIALS, USERS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import { ROLE_PERMISSIONS } from "@/lib/commerce-rules";
import type { StaffRole, UserProfile } from "@/types/commerce";

const AUTH_STORAGE_KEY = "shopmate_auth_v1";
const REGISTERED_USERS_KEY = "shopmate_registered_users_v1";
const CUSTOMER_OVERRIDES_KEY = "shopmate_customer_overrides_v1";

const EMPTY_REGISTERED: StoredRegisteredUser[] = [];

interface CustomerOverride {
  fullName?: string;
  phone?: string;
  status?: UserProfile["status"];
  password?: string;
}

type CustomerOverridesMap = Record<string, CustomerOverride>;

interface StoredRegisteredUser {
  profile: UserProfile;
  password: string;
}

type Listener = () => void;
const authListeners = new Set<Listener>();

let cachedAuthRaw: string | null = null;
let cachedAuthUser: UserProfile | null = null;

function emitAuthChange() {
  for (const listener of authListeners) {
    listener();
  }
}

function readAuthSnapshot(): UserProfile | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (raw === cachedAuthRaw) {
      return cachedAuthUser;
    }
    if (!raw) {
      cachedAuthRaw = raw;
      cachedAuthUser = null;
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof (parsed as UserProfile).id !== "string" ||
      typeof (parsed as UserProfile).email !== "string" ||
      ((parsed as UserProfile).userType !== "customer" &&
        (parsed as UserProfile).userType !== "staff")
    ) {
      cachedAuthRaw = raw;
      cachedAuthUser = null;
      return null;
    }
    cachedAuthRaw = raw;
    cachedAuthUser = parsed as UserProfile;
    return cachedAuthUser;
  } catch {
    cachedAuthRaw = null;
    cachedAuthUser = null;
    return null;
  }
}

function writeAuthSnapshot(user: UserProfile | null) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (!user) {
      cachedAuthRaw = null;
      cachedAuthUser = null;
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      const serialized = JSON.stringify(user);
      cachedAuthRaw = serialized;
      cachedAuthUser = user;
      window.localStorage.setItem(AUTH_STORAGE_KEY, serialized);
    }
    emitAuthChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToAuth(listener: Listener): () => void {
  authListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      authListeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === AUTH_STORAGE_KEY ||
      event.key === REGISTERED_USERS_KEY
    ) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    authListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerAuthSnapshot(): UserProfile | null {
  return null;
}

function readRegisteredUsers(): StoredRegisteredUser[] {
  if (typeof window === "undefined") {
    return EMPTY_REGISTERED;
  }
  try {
    const raw = window.localStorage.getItem(REGISTERED_USERS_KEY);
    if (!raw) return EMPTY_REGISTERED;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_REGISTERED;
    return parsed.filter(
      (entry): entry is StoredRegisteredUser =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as StoredRegisteredUser).password === "string" &&
        Boolean((entry as StoredRegisteredUser).profile)
    );
  } catch {
    return EMPTY_REGISTERED;
  }
}

function writeRegisteredUsers(users: StoredRegisteredUser[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage errors cleanly
  }
}

function readCustomerOverrides(): CustomerOverridesMap {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(CUSTOMER_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as CustomerOverridesMap;
  } catch {
    return {};
  }
}

function writeCustomerOverrides(map: CustomerOverridesMap) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOMER_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors cleanly
  }
}

function findStaffAccount(email: string): UserProfile | null {
  const normalized = email.trim().toLowerCase();
  if (normalized === "alex.chen@shopmate.com") {
    return USERS.find((u) => u.id === "staff-01") ?? null;
  }
  return (
    USERS.find(
      (u) => u.userType === "staff" && u.email.toLowerCase() === normalized
    ) ?? null
  );
}

export interface StaffMfaChallenge {
  mfaRequired: boolean;
  mfaSetupRequired: boolean;
  challengeToken: string;
  otpauthUri?: string | null;
  staffEmail: string;
}

export type AuthActionResult =
  | { ok: true; user: UserProfile; mfaChallenge?: StaffMfaChallenge }
  | { ok: false; error: string };

export interface RegisterCustomerInput {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface UpdateProfileInput {
  firstName: string;
  lastName: string;
  phone?: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface AuthContextValue {
  currentUser: UserProfile | null;
  isAuthLoading: boolean;
  loginCustomer: (email: string, password: string) => Promise<AuthActionResult>;
  registerCustomer: (input: RegisterCustomerInput) => Promise<AuthActionResult>;
  validateStaffCredentials: (
    email: string,
    password: string
  ) => Promise<AuthActionResult>;
  loginStaff: (
    email: string,
    password: string,
    mfaCode: string
  ) => Promise<AuthActionResult>;
  updateProfile: (input: UpdateProfileInput) => Promise<AuthActionResult>;
  changePassword: (input: ChangePasswordInput) => Promise<AuthActionResult>;
  deleteAccount: () => Promise<AuthActionResult>;
  switchStaffRole: (role: StaffRole) => AuthActionResult;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

function dispatchAuthChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("shopmate:auth-changed"));
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const storedUser = React.useSyncExternalStore(
    subscribeToAuth,
    readAuthSnapshot,
    getServerAuthSnapshot
  );

  const [apiUser, setApiUser] = React.useState<UserProfile | null>(null);
  const [isAuthLoading, setIsAuthLoading] = React.useState<boolean>(IS_API_MODE);
  const mfaChallengeRef = React.useRef<StaffMfaChallenge | null>(null);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    let cancelled = false;

    async function hydrateSession() {
      const isAdminRoute =
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/admin");

      const primaryEndpoint = isAdminRoute
        ? "/v1/auth/admin/me"
        : "/v1/auth/customer/me";
      const primaryRealm = isAdminRoute ? "admin" : "customer";

      try {
        const res = await apiGet<{ user: UserProfile }>(primaryEndpoint, {
          realm: primaryRealm,
        });
        if (!cancelled) {
          setApiUser(res.user);
        }
      } catch {
        if (!cancelled) {
          setApiUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsAuthLoading(false);
        }
      }
    }

    void hydrateSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const loginCustomer = React.useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !password) {
        return { ok: false, error: "Please enter both email and password." };
      }

      if (IS_API_MODE) {
        try {
          const res = await apiPost<{ user: UserProfile }>(
            "/v1/auth/customer/login",
            { email: normalized, password },
            { realm: "customer", skipRefresh: true }
          );
          setApiUser(res.user);
          dispatchAuthChanged();
          return { ok: true, user: res.user };
        } catch (err) {
          return { ok: false, error: getErrorMessage(err, "Sign in failed.") };
        }
      }

      // Enforce strict realm separation
      const staffMatch = findStaffAccount(normalized);
      if (staffMatch) {
        return {
          ok: false,
          error: "Staff accounts must sign in at the Admin Portal.",
        };
      }

      const registered = readRegisteredUsers();
      const registeredMatch = registered.find(
        (entry) => entry.profile.email.toLowerCase() === normalized
      );
      if (registeredMatch) {
        if (registeredMatch.password !== password) {
          return { ok: false, error: "Invalid email or password." };
        }
        if (registeredMatch.profile.status !== "active") {
          return {
            ok: false,
            error:
              registeredMatch.profile.status === "deleted"
                ? "This customer account has been deleted."
                : `This account is currently ${registeredMatch.profile.status}. Contact support for assistance.`,
          };
        }
        const activeProfile: UserProfile = {
          ...registeredMatch.profile,
          lastLoginAt: new Date().toISOString(),
        };
        writeAuthSnapshot(activeProfile);
        return { ok: true, user: activeProfile };
      }

      const seededCustomer = USERS.find(
        (u) => u.userType === "customer" && u.email.toLowerCase() === normalized
      );
      if (!seededCustomer) {
        return {
          ok: false,
          error:
            "No customer account found with that email. Try customer@example.com or create an account.",
        };
      }

      const overrides = readCustomerOverrides();
      const override = overrides[normalized];
      const mergedCustomer: UserProfile = {
        ...seededCustomer,
        fullName: override?.fullName ?? seededCustomer.fullName,
        phone:
          override && "phone" in override
            ? override.phone
            : seededCustomer.phone,
        status: override?.status ?? seededCustomer.status,
      };

      const expectedPassword =
        override?.password ?? DEMO_CREDENTIALS.customer.password;
      if (password !== expectedPassword) {
        return { ok: false, error: "Invalid email or password." };
      }

      if (mergedCustomer.status !== "active") {
        return {
          ok: false,
          error:
            mergedCustomer.status === "deleted"
              ? "This customer account has been deleted."
              : `This account is currently ${mergedCustomer.status}. Contact support for assistance.`,
        };
      }

      const sessionUser: UserProfile = {
        ...mergedCustomer,
        lastLoginAt: new Date().toISOString(),
      };
      writeAuthSnapshot(sessionUser);
      return { ok: true, user: sessionUser };
    },
    []
  );

  const registerCustomer = React.useCallback(
    async (input: RegisterCustomerInput): Promise<AuthActionResult> => {
      const firstName = input.firstName.trim();
      const lastName = input.lastName.trim();
      const email = input.email.trim().toLowerCase();

      if (!firstName || !lastName) {
        return { ok: false, error: "First and last name are required." };
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { ok: false, error: "Enter a valid email address." };
      }
      if (input.password.length < 12) {
        return {
          ok: false,
          error: "Password must be at least 12 characters long.",
        };
      }

      if (IS_API_MODE) {
        try {
          const res = await apiPost<{ user: UserProfile }>(
            "/v1/auth/customer/register",
            {
              firstName,
              lastName,
              email,
              password: input.password,
            },
            { realm: "customer", skipRefresh: true }
          );
          setApiUser(res.user);
          dispatchAuthChanged();
          return { ok: true, user: res.user };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create customer account."),
          };
        }
      }

      if (findStaffAccount(email)) {
        return {
          ok: false,
          error: "Staff accounts cannot be registered as customer accounts.",
        };
      }

      const existingSeeded = USERS.find(
        (u) => u.email.toLowerCase() === email
      );
      const registered = readRegisteredUsers();
      const existingRegistered = registered.find(
        (entry) => entry.profile.email.toLowerCase() === email
      );

      if (existingSeeded || existingRegistered) {
        return {
          ok: false,
          error: "An account with this email already exists. Please sign in.",
        };
      }

      const nowIso = new Date().toISOString();
      const newProfile: UserProfile = {
        id: `cust-local-${registered.length + 1}`,
        email,
        fullName: `${firstName} ${lastName}`,
        userType: "customer",
        status: "active",
        mfaEnabled: false,
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };

      writeRegisteredUsers([
        ...registered,
        { profile: newProfile, password: input.password },
      ]);
      writeAuthSnapshot(newProfile);
      return { ok: true, user: newProfile };
    },
    []
  );

  const validateStaffCredentials = React.useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !password) {
        return {
          ok: false,
          error: "Enter your staff email and password.",
        };
      }

      if (IS_API_MODE) {
        try {
          const challenge = await apiPost<StaffMfaChallenge>(
            "/v1/auth/admin/login",
            { email: normalized, password },
            { realm: "admin", skipRefresh: true }
          );
          mfaChallengeRef.current = challenge;
          const placeholderUser: UserProfile = {
            id: "pending-mfa",
            email: challenge.staffEmail,
            fullName: challenge.staffEmail,
            userType: "staff",
            status: "active",
            mfaEnabled: true,
            createdAt: new Date().toISOString(),
          };
          return { ok: true, user: placeholderUser, mfaChallenge: challenge };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Invalid staff credentials."),
          };
        }
      }

      const registeredCustomer = readRegisteredUsers().find(
        (entry) => entry.profile.email.toLowerCase() === normalized
      );
      const seededCustomer = USERS.find(
        (u) => u.userType === "customer" && u.email.toLowerCase() === normalized
      );
      if (seededCustomer || registeredCustomer) {
        return {
          ok: false,
          error:
            "Customer accounts cannot sign in to the Staff Portal. Use Storefront Sign In.",
        };
      }

      const staffMatch = findStaffAccount(normalized);
      if (!staffMatch) {
        return {
          ok: false,
          error: "Staff account not recognized. Try superadmin@example.com.",
        };
      }

      if (staffMatch.status !== "active") {
        return {
          ok: false,
          error: `Staff account status is "${staffMatch.status}". Only active staff can sign in.`,
        };
      }

      if (password !== DEMO_CREDENTIALS.staff.password) {
        return {
          ok: false,
          error: "Invalid staff email or password.",
        };
      }

      return { ok: true, user: staffMatch };
    },
    []
  );

  const loginStaff = React.useCallback(
    async (
      email: string,
      password: string,
      mfaCode: string
    ): Promise<AuthActionResult> => {
      if (IS_API_MODE) {
        const cleanCode = mfaCode.trim();
        if (!/^\d{6}$/.test(cleanCode)) {
          return {
            ok: false,
            error: "Enter a valid 6-digit authenticator code.",
          };
        }
        const challengeToken = mfaChallengeRef.current?.challengeToken;
        if (!challengeToken) {
          return {
            ok: false,
            error: "MFA challenge expired. Re-enter your credentials.",
          };
        }
        try {
          const res = await apiPost<{ user: UserProfile }>(
            "/v1/auth/admin/mfa/verify",
            { challengeToken, code: cleanCode },
            { realm: "admin", skipRefresh: true }
          );
          mfaChallengeRef.current = null;
          setApiUser(res.user);
          dispatchAuthChanged();
          return { ok: true, user: res.user };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Invalid authenticator code."),
          };
        }
      }

      const credCheck = await validateStaffCredentials(email, password);
      if (!credCheck.ok) {
        return credCheck;
      }

      const cleanCode = mfaCode.trim();
      if (!/^\d{6}$/.test(cleanCode)) {
        return {
          ok: false,
          error: "Enter a valid 6-digit TOTP authenticator code (e.g., 123456).",
        };
      }

      const sessionUser: UserProfile = {
        ...credCheck.user,
        lastLoginAt: new Date().toISOString(),
      };
      writeAuthSnapshot(sessionUser);
      return { ok: true, user: sessionUser };
    },
    [validateStaffCredentials]
  );

  const updateProfile = React.useCallback(
    async (input: UpdateProfileInput): Promise<AuthActionResult> => {
      const firstName = input.firstName.trim();
      const lastName = input.lastName.trim();
      const phone = input.phone?.trim() || undefined;

      if (!firstName || !lastName) {
        return {
          ok: false,
          error: "First name and last name are required.",
        };
      }

      if (IS_API_MODE) {
        try {
          const res = await apiPatch<{ user: UserProfile }>(
            "/v1/auth/customer/profile",
            { firstName, lastName, phone: phone ?? null },
            { realm: "customer" }
          );
          setApiUser(res.user);
          return { ok: true, user: res.user };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update profile."),
          };
        }
      }

      const current = readAuthSnapshot();
      if (!current || current.userType !== "customer") {
        return { ok: false, error: "No active customer session found." };
      }

      const updatedProfile: UserProfile = {
        ...current,
        fullName: `${firstName} ${lastName}`,
        phone,
      };

      const emailKey = current.email.toLowerCase();
      const registered = readRegisteredUsers();
      const regIndex = registered.findIndex(
        (entry) => entry.profile.email.toLowerCase() === emailKey
      );
      if (regIndex >= 0) {
        const nextRegistered = [...registered];
        nextRegistered[regIndex] = {
          ...nextRegistered[regIndex],
          profile: updatedProfile,
        };
        writeRegisteredUsers(nextRegistered);
      } else {
        const overrides = readCustomerOverrides();
        writeCustomerOverrides({
          ...overrides,
          [emailKey]: {
            ...overrides[emailKey],
            fullName: updatedProfile.fullName,
            phone: updatedProfile.phone,
          },
        });
      }

      writeAuthSnapshot(updatedProfile);
      return { ok: true, user: updatedProfile };
    },
    []
  );

  const changePassword = React.useCallback(
    async (input: ChangePasswordInput): Promise<AuthActionResult> => {
      const currentPassword = input.currentPassword;
      const newPassword = input.newPassword;

      if (!currentPassword) {
        return { ok: false, error: "Enter your current password." };
      }
      if (newPassword.length < 12) {
        return {
          ok: false,
          error: "New password must be at least 12 characters long.",
        };
      }
      if (newPassword === currentPassword) {
        return {
          ok: false,
          error: "New password must differ from your current password.",
        };
      }

      if (IS_API_MODE) {
        if (!apiUser || apiUser.userType !== "customer") {
          return { ok: false, error: "No active customer session found." };
        }
        try {
          await apiPost(
            "/v1/auth/customer/change-password",
            { currentPassword, newPassword },
            { realm: "customer" }
          );
          return { ok: true, user: apiUser };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to change password."),
          };
        }
      }

      const current = readAuthSnapshot();
      if (!current || current.userType !== "customer") {
        return { ok: false, error: "No active customer session found." };
      }

      const emailKey = current.email.toLowerCase();
      const registered = readRegisteredUsers();
      const regIndex = registered.findIndex(
        (entry) => entry.profile.email.toLowerCase() === emailKey
      );

      if (regIndex >= 0) {
        if (registered[regIndex].password !== currentPassword) {
          return {
            ok: false,
            error: "Current password does not match your account password.",
          };
        }
        const nextRegistered = [...registered];
        nextRegistered[regIndex] = {
          ...nextRegistered[regIndex],
          password: newPassword,
        };
        writeRegisteredUsers(nextRegistered);
      } else {
        const overrides = readCustomerOverrides();
        const existingOverride = overrides[emailKey];
        const expectedCurrent =
          existingOverride?.password ?? DEMO_CREDENTIALS.customer.password;
        if (currentPassword !== expectedCurrent) {
          return {
            ok: false,
            error: "Current password does not match your account password.",
          };
        }
        writeCustomerOverrides({
          ...overrides,
          [emailKey]: {
            ...existingOverride,
            password: newPassword,
          },
        });
      }

      return { ok: true, user: current };
    },
    [apiUser]
  );

  const deleteAccount = React.useCallback(async (): Promise<AuthActionResult> => {
    if (IS_API_MODE) {
      if (!apiUser || apiUser.userType !== "customer") {
        return { ok: false, error: "No active customer session found." };
      }
      try {
        await apiDelete("/v1/auth/customer/account", { realm: "customer" });
        const deletedProfile: UserProfile = {
          ...apiUser,
          status: "deleted",
        };
        setApiUser(null);
        dispatchAuthChanged();
        return { ok: true, user: deletedProfile };
      } catch (err) {
        return {
          ok: false,
          error: getErrorMessage(err, "Unable to delete customer account."),
        };
      }
    }

    const current = readAuthSnapshot();
    if (!current || current.userType !== "customer") {
      return { ok: false, error: "No active customer session found." };
    }

    const deletedProfile: UserProfile = {
      ...current,
      status: "deleted",
    };

    const emailKey = current.email.toLowerCase();
    const registered = readRegisteredUsers();
    const regIndex = registered.findIndex(
      (entry) => entry.profile.email.toLowerCase() === emailKey
    );

    if (regIndex >= 0) {
      const nextRegistered = [...registered];
      nextRegistered[regIndex] = {
        ...nextRegistered[regIndex],
        profile: deletedProfile,
      };
      writeRegisteredUsers(nextRegistered);
    } else {
      const overrides = readCustomerOverrides();
      writeCustomerOverrides({
        ...overrides,
        [emailKey]: {
          ...overrides[emailKey],
          status: "deleted",
        },
      });
    }

    writeAuthSnapshot(null);
    return { ok: true, user: deletedProfile };
  }, [apiUser]);

  const switchStaffRole = React.useCallback(
    (role: StaffRole): AuthActionResult => {
      if (IS_API_MODE) {
        return {
          ok: false,
          error:
            "Role switching is disabled in live API mode. Sign in with a dedicated staff account.",
        };
      }
      const current = readAuthSnapshot();
      if (!current || current.userType !== "staff") {
        return {
          ok: false,
          error: "Only authenticated staff sessions can switch RBAC roles.",
        };
      }
      const updatedStaff: UserProfile = {
        ...current,
        staffRole: role,
        permissions: ROLE_PERMISSIONS[role],
      };
      writeAuthSnapshot(updatedStaff);
      return { ok: true, user: updatedStaff };
    },
    []
  );

  const logout = React.useCallback(async () => {
    if (IS_API_MODE) {
      const endpoint =
        apiUser?.userType === "staff"
          ? "/v1/auth/admin/logout"
          : "/v1/auth/customer/logout";
      const realm = apiUser?.userType === "staff" ? "admin" : "customer";
      try {
        await apiPost(endpoint, {}, { realm, skipRefresh: true });
      } catch {
        // Always clear client session state cleanly
      }
      setApiUser(null);
      dispatchAuthChanged();
      return;
    }
    writeAuthSnapshot(null);
  }, [apiUser?.userType]);

  const effectiveUser = IS_API_MODE ? apiUser : storedUser;

  const value = React.useMemo<AuthContextValue>(
    () => ({
      currentUser: effectiveUser,
      isAuthLoading,
      loginCustomer,
      registerCustomer,
      validateStaffCredentials,
      loginStaff,
      updateProfile,
      changePassword,
      deleteAccount,
      switchStaffRole,
      logout,
    }),
    [
      effectiveUser,
      isAuthLoading,
      loginCustomer,
      registerCustomer,
      validateStaffCredentials,
      loginStaff,
      updateProfile,
      changePassword,
      deleteAccount,
      switchStaffRole,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<AuthContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      currentUser: null,
      isAuthLoading: IS_API_MODE,
    };
  }, [ctx, isHydrated]);
}
