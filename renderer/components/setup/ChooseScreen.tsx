"use client";

import { DoorOpen, Server } from "lucide-react";

export function ChooseScreen({
  onHost,
  onJoin,
}: {
  onHost: () => void;
  onJoin: () => void;
}) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-app text-main">
      <section className="flex w-1/2 flex-col items-center justify-center border-r border-subtle bg-sidebar p-16 text-center">
        <div className="max-w-md">
          <div className="mx-auto mb-8 flex h-20 w-20 items-center justify-center rounded-2xl border border-subtle bg-input">
            <DoorOpen className="h-9 w-9 text-accent" />
          </div>
          <h1 className="mb-3 text-3xl font-semibold">Join a Citadel</h1>
          <p className="mb-10 text-base leading-relaxed text-muted">
            A friend already set one up. You only need the invite code they
            gave you — no tokens, no setup.
          </p>
          <button
            onClick={onJoin}
            className="rounded-xl border border-accent px-8 py-4 text-base font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
          >
            I have an invite code
          </button>
        </div>
      </section>

      <section className="flex w-1/2 flex-col items-center justify-center p-16 text-center">
        <div className="max-w-md">
          <div className="mx-auto mb-8 flex h-20 w-20 items-center justify-center rounded-2xl border border-subtle bg-input">
            <Server className="h-9 w-9 text-accent" />
          </div>
          <h1 className="mb-3 text-3xl font-semibold">Host a Citadel</h1>
          <p className="mb-10 text-base leading-relaxed text-muted">
            Start a new space. Citadel builds the database, deploys the
            functions and checks everything for you.
          </p>
          <button
            onClick={onHost}
            className="rounded-xl bg-accent px-8 py-4 text-base font-semibold text-white transition-opacity hover:opacity-90"
          >
            Set up a new Citadel
          </button>
        </div>
      </section>
    </div>
  );
}
