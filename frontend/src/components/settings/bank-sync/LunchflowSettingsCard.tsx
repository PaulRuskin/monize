"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { getErrorMessage } from "@/lib/errors";
import { lunchflowApi } from "@/lib/lunchflow";
import type { LunchflowDiscovery, LunchflowStatus } from "@/types/lunchflow";
import { BankSyncExternalLink } from "./BankSyncExternalLink";

type Status =
  | { state: "loading" }
  | { state: "failed"; data?: LunchflowStatus }
  | { state: "ready"; data: LunchflowStatus };

export function LunchflowSettingsCard({
  disabled = false,
  onChanged,
}: {
  disabled?: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const t = useTranslations("settings.bankSync.lunchflow");
  const loadFailed = useTranslations("settings.bankSync.loadFailed");
  const common = useTranslations("common");
  const [status, setStatus] = useState<Status>({ state: "loading" });
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<LunchflowDiscovery | null>(null);
  const [confirm, setConfirm] = useState<"replace" | "remove" | null>(null);
  const pendingKey = useRef("");
  const inFlight = useRef(false);
  const active = useRef(true);
  const statusRequest = useRef(0);

  const refreshStatus = useCallback(() => {
    const request = ++statusRequest.current;
    return lunchflowApi
      .getStatus()
      .then((data) => {
        if (active.current && request === statusRequest.current) {
          setStatus({ state: "ready", data });
        }
      })
      .catch(() => {
        if (active.current && request === statusRequest.current) {
          setStatus((previous) => ({
            state: "failed",
            data: "data" in previous ? previous.data : undefined,
          }));
        }
      });
  }, []);

  useEffect(() => {
    active.current = true;
    void refreshStatus();
    return () => {
      active.current = false;
      pendingKey.current = "";
    };
  }, [refreshStatus]);

  const run = async (operation: () => Promise<LunchflowDiscovery | null>) => {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setDiscovery(null);
    try {
      const result = await operation();
      if (active.current) setDiscovery(result);
    } catch (failure) {
      if (active.current) setError(getErrorMessage(failure, t("failed")));
    } finally {
      await refreshStatus();
      try {
        await onChanged();
      } catch (failure) {
        if (active.current) setError(getErrorMessage(failure, t("failed")));
      } finally {
        inFlight.current = false;
        if (active.current) setBusy(false);
      }
    }
  };

  const connect = (value: string, replace: boolean) =>
    run(async () => {
      const result = await lunchflowApi.connect(value, replace);
      return result.discovery;
    });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (
      inFlight.current ||
      disabled ||
      !apiKey.trim() ||
      status.state !== "ready"
    ) {
      return;
    }
    const value = apiKey.trim();
    setApiKey("");
    if (status.data.credentialSet) {
      pendingKey.current = value;
      setConfirm("replace");
    } else {
      void connect(value, false);
    }
  };

  const confirmAction = () => {
    const action = confirm;
    setConfirm(null);
    if (action === "replace") {
      const value = pendingKey.current;
      pendingKey.current = "";
      if (value) void connect(value, true);
    } else if (action === "remove") {
      void run(async () => {
        await lunchflowApi.remove();
        return null;
      });
    }
  };

  const configured = "data" in status && !!status.data?.credentialSet;
  const allowed = status.state === "ready" && status.data.encryptionAvailable;

  return (
    <Card padding="md" className="mb-6">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
        {t.rich("description", {
          dashboard: (chunks) => (
            <BankSyncExternalLink href="https://www.lunchflow.app">
              {chunks}
            </BankSyncExternalLink>
          ),
        })}
      </p>
      {status.state === "loading" && <LoadingSpinner />}
      {status.state === "failed" && (
        <div role="alert" className="mt-3">
          <p>{t("loadFailed")}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refreshStatus()}
          >
            {loadFailed("retry")}
          </Button>
        </div>
      )}
      {configured && (
        <p role="status" className="mt-3 text-sm">
          {t(status.state === "failed" ? "lastKnownConnected" : "connected")}
        </p>
      )}
      {status.state === "ready" && !allowed && (
        <p role="alert">{t("encryptionRequired")}</p>
      )}
      <form onSubmit={submit} className="mt-4 space-y-3">
        <Input
          id="lunchflow-api-key"
          label={t("apiKey")}
          type="password"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          maxLength={512}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={disabled || busy || !allowed}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={disabled || busy || !allowed || !apiKey.trim()}
          >
            {busy ? common("loading") : t("connect")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              disabled || busy || !configured || status.state !== "ready"
            }
            onClick={() => void run(() => lunchflowApi.discover())}
          >
            {t("refresh")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              disabled || busy || !configured || status.state !== "ready"
            }
            onClick={() => setConfirm("remove")}
          >
            {t("remove")}
          </Button>
        </div>
      </form>
      {error && (
        <div
          role="alert"
          className="mt-3 text-sm text-red-600 dark:text-red-400"
        >
          <p>{t("failed")}</p>
          <p>{error}</p>
        </div>
      )}
      {discovery && (!discovery.ok || discovery.errors.length > 0) && (
        <div
          role="alert"
          className="mt-3 text-sm text-amber-700 dark:text-amber-300"
        >
          <p>
            {t(
              discovery.ok ? "reviewNeeded" : "savedDiscoveryFailed",
            )}
          </p>
          {discovery.errors.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {discovery.errors.map((code) => (
                <li key={code}>{t(`errors.${code}`)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm === "remove" ? t("removeTitle") : t("replaceTitle")}
        message={confirm === "remove" ? t("removeBody") : t("replaceBody")}
        confirmLabel={confirm === "remove" ? t("remove") : t("connect")}
        variant={confirm === "remove" ? "danger" : "warning"}
        onConfirm={confirmAction}
        onCancel={() => {
          pendingKey.current = "";
          setConfirm(null);
        }}
      />
    </Card>
  );
}
