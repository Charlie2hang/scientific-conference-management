"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, ShieldCheck, UserRoundCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type AccountSummary = {
  id: string;
  name: string;
  email: string;
  role: "AUTHOR" | "REVIEWER";
  authoredCount: number;
  completedCount: number;
  pendingCount: number;
};

type ApiResult = {
  ok?: boolean;
  role?: "AUTHOR" | "REVIEWER";
  error?: string;
};

export default function ReviewerManager({
  accounts,
}: {
  accounts: AccountSummary[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<AccountSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const query = search.trim().toLowerCase();
  const filteredAccounts = accounts.filter((account) =>
    `${account.name} ${account.email} ${account.role}`
      .toLowerCase()
      .includes(query)
  );

  const reviewerCount = accounts.filter(
    (account) => account.role === "REVIEWER"
  ).length;
  const authorCount = accounts.length - reviewerCount;

  function beginChange(account: AccountSummary) {
    if (busy) return;
    setError("");
    setMessage("");
    setSelected(account);
  }

  async function confirmChange() {
    if (!selected || busy) return;

    const account = selected;
    const nextRole =
      account.role === "AUTHOR" ? "REVIEWER" : "AUTHOR";

    setBusy(true);
    setError("");

    try {
      const response = await fetch(
        `/api/chair/users/${encodeURIComponent(account.id)}/reviewer-role`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: nextRole }),
        }
      );

      const result = (await response.json()) as ApiResult;

      if (
        !response.ok ||
        result.ok !== true ||
        result.role !== nextRole
      ) {
        throw new Error(
          result.error ?? `Role change failed (HTTP ${response.status}).`
        );
      }

      setSelected(null);
      setMessage(
        `${account.name} is now ${nextRole}. Their existing sessions have been revoked.`
      );
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Role change failed."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Card className="gap-0 py-0 shadow-sm">
          <CardContent className="p-5">
            <p className="text-xs text-gray-500">Manageable Accounts</p>
            <p className="mt-2 text-2xl font-bold">{accounts.length}</p>
          </CardContent>
        </Card>
        <Card className="gap-0 py-0 shadow-sm">
          <CardContent className="p-5">
            <p className="text-xs text-gray-500">Authors</p>
            <p className="mt-2 text-2xl font-bold">{authorCount}</p>
          </CardContent>
        </Card>
        <Card className="gap-0 py-0 shadow-sm">
          <CardContent className="p-5">
            <p className="text-xs text-gray-500">Reviewers</p>
            <p className="mt-2 text-2xl font-bold">{reviewerCount}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="gap-0 py-0 shadow-sm">
        <CardContent className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Registered Accounts</h2>
              <p className="mt-1 text-sm text-gray-600">
                Find an account by name, email, or role.
              </p>
            </div>
            <Badge variant="outline">{filteredAccounts.length} shown</Badge>
          </div>

          <div className="relative mt-5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-500"
            />
            <Input
              aria-label="Search registered accounts"
              placeholder="Search name or email..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9"
            />
          </div>

          {message && (
            <p
              role="status"
              className="mt-4 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800"
            >
              {message}
            </p>
          )}

          <div className="mt-5 space-y-3">
            {filteredAccounts.length === 0 && (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-gray-500">
                No matching accounts.
              </div>
            )}

            {filteredAccounts.map((account) => {
              const isReviewer = account.role === "REVIEWER";
              const blocked = isReviewer
                ? account.pendingCount > 0
                : account.authoredCount > 0;

              return (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gray-200 p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{account.name}</p>
                      <Badge
                        variant="outline"
                        className={
                          isReviewer
                            ? "border-blue-200 bg-blue-50 text-blue-800"
                            : "border-gray-200 bg-gray-50 text-gray-700"
                        }
                      >
                        {account.role}
                      </Badge>
                    </div>
                    <p className="mt-1 break-all text-sm text-gray-600">
                      {account.email}
                    </p>
                    <p className="mt-2 text-xs text-gray-500">
                      Papers authored: {account.authoredCount}
                      {" · "}Pending reviews: {account.pendingCount}
                      {" · "}Completed reviews: {account.completedCount}
                    </p>

                    {blocked && (
                      <p className="mt-2 text-xs font-medium text-amber-700">
                        {isReviewer
                          ? "Cannot revoke while reviews are unfinished."
                          : "Cannot promote an account with existing submissions."}
                      </p>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={blocked || busy}
                    onClick={() => beginChange(account)}
                    className="shrink-0"
                  >
                    {isReviewer ? (
                      <ShieldCheck className="size-4" />
                    ) : (
                      <UserRoundCheck className="size-4" />
                    )}
                    {isReviewer ? "Revoke Reviewer" : "Grant Reviewer"}
                  </Button>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <AlertDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (busy) return;
          if (!open) {
            setSelected(null);
            setError("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selected?.role === "AUTHOR"
                ? "Grant Reviewer access?"
                : "Revoke Reviewer access?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selected?.name} ({selected?.email}) will become {" "}
              <strong>
                {selected?.role === "AUTHOR" ? "REVIEWER" : "AUTHOR"}
              </strong>
              . Their existing login sessions will be revoked and they
              must sign in again. Existing submissions and reviews will
              not be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              disabled={busy}
              variant={selected?.role === "REVIEWER" ? "destructive" : "default"}
              onClick={() => void confirmChange()}
            >
              {busy
                ? "Saving..."
                : selected?.role === "AUTHOR"
                  ? "Confirm Grant"
                  : "Confirm Revoke"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
