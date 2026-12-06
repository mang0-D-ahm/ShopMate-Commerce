"use client";

import * as React from "react";
import { USERS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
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

// Convenience alias so superadmin@example.com resolves to the super_admin profile
const SUPER_ADMIN_ALIAS: UserProfile = {
  id: "staff-01",
  email: "superadmin@example.com",
  fullName: "Alex Chen",
  phone: "(973) 555-0101",
  userType: "staff",
  status: "active",
  staffRole: "super_admin",
  permissions: ROLE_PERMISSIONS.super_admin,
  mfaEnabled: true,
  createdAt: "2026-01-15T09:00:00Z",
};

function findStaffAccount(email: string): UserProfile | null {
  const normalized = email.trim().toLowerCase();
  if (normalized === "superadmin@example.com") {
    return SUPER_ADMIN_ALIAS;
  }
  return (
    USERS.find(
      (u) => u.userType === "staff" && u.email.toLowerCase() === normalized
    ) ?? null
  );
}

export type AuthActionResult =
  | { ok: true; user: UserProfile }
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
  loginCustomer: (email: string, password: string) => AuthActionResult;
  registerCustomer: (input: RegisterCustomerInput) => AuthActionResult;
  validateStaffCredentials: (email: string, password: string) => AuthActionResult;
  loginStaff: (
    email: string,
    password: string,
    mfaCode: string
  ) => AuthActionResult;
  updateProfile: (input: UpdateProfileInput) => AuthActionResult;
  changePassword: (input: ChangePasswordInput) => AuthActionResult;
  deleteAccount: () => AuthActionResult;
  switchStaffRole: (role: StaffRole) => AuthActionResult;
  logout: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const storedUser = React.useSyncExternalStore(
    subscribeToAuth,
    readAuthSnapshot,
    getServerAuthSnapshot
  );

  const loginCustomer = React.useCallback(
    (email: string, password: string): AuthActionResult => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !password) {
        return { ok: false, error: "Please enter both email and password." };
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

      if (override?.password && override.password !== password) {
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
    (input: RegisterCustomerInput): AuthActionResult => {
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
    (email: string, password: string): AuthActionResult => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !password) {
        return {
          ok: false,
          error: "Enter your staff email and password.",
        };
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
          error:
            "Staff account not recognized. Try superadmin@example.com or alex.chen@shopmate.com.",
        };
      }

      if (staffMatch.status !== "active") {
        return {
          ok: false,
          error: `Staff account status is "${staffMatch.status}". Only active staff can sign in.`,
        };
      }

      return { ok: true, user: staffMatch };
    },
    []
  );

  const loginStaff = React.useCallback(
    (email: string, password: string, mfaCode: string): AuthActionResult => {
      const credCheck = validateStaffCredentials(email, password);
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
    (input: UpdateProfileInput): AuthActionResult => {
      const current = readAuthSnapshot();
      if (!current || current.userType !== "customer") {
        return { ok: false, error: "No active customer session found." };
      }

      const firstName = input.firstName.trim();
      const lastName = input.lastName.trim();
      const phone = input.phone?.trim() || undefined;

      if (!firstName || !lastName) {
        return {
          ok: false,
          error: "First name and last name are required.",
        };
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
    (input: ChangePasswordInput): AuthActionResult => {
      const current = readAuthSnapshot();
      if (!current || current.userType !== "customer") {
        return { ok: false, error: "No active customer session found." };
      }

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
        if (
          existingOverride?.password &&
          existingOverride.password !== currentPassword
        ) {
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
    []
  );

  const deleteAccount = React.useCallback((): AuthActionResult => {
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
  }, []);

  const switchStaffRole = React.useCallback(
    (role: StaffRole): AuthActionResult => {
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

  const logout = React.useCallback(() => {
    writeAuthSnapshot(null);
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      currentUser: storedUser,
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
      storedUser,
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
    };
  }, [ctx, isHydrated]);
}
