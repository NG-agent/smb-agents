import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import crypto from "crypto";

/**
 * Simple auth setup. Supports:
 * - Google OAuth (if GOOGLE_CLIENT_ID/SECRET are set)
 * - Demo credentials (email-based, no password for MVP)
 */
export const authOptions: NextAuthOptions = {
  providers: [
    // Google OAuth (optional — needs env vars)
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : []),

    // Simple email login (MVP — no password, just identify the user)
    CredentialsProvider({
      name: "Email",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "you@company.com" },
        name: { label: "Name", type: "text", placeholder: "Your name" },
      },
      async authorize(credentials) {
        if (!credentials?.email) return null;
        // Generate deterministic ID from email
        const id = crypto.createHash("sha256").update(credentials.email.toLowerCase()).digest("hex").slice(0, 16);
        return {
          id,
          email: credentials.email.toLowerCase(),
          name: credentials.name || credentials.email.split("@")[0],
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.userId = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.userId;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  secret: process.env.NEXTAUTH_SECRET || "dev-secret-change-in-production",
};
