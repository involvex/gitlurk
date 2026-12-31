import { useEffect, useRef } from 'react';
import { dispatcher } from '../dispatcher';
import {
  formatSecretScanMessage,
  secretScanConfirmLabel,
} from '../lib/secret-scan';
import { useAppStore } from '../stores';
import { ConfirmDialog } from './ConfirmDialog';

export function SecretScanConfirmDialog() {
  const pendingSecretScan = useAppStore((s) => s.pendingSecretScan);
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const previousRepoPath = useRef(activeRepoPath);

  useEffect(() => {
    if (previousRepoPath.current !== activeRepoPath) {
      previousRepoPath.current = activeRepoPath;
      useAppStore.getState().clearPendingSecretScan();
    }
  }, [activeRepoPath]);

  if (!pendingSecretScan) return null;

  return (
    <ConfirmDialog
      title="Possible secrets in staged changes"
      message={formatSecretScanMessage(
        pendingSecretScan.findings,
        pendingSecretScan.skippedFiles,
        pendingSecretScan.action,
      )}
      confirmLabel={secretScanConfirmLabel(pendingSecretScan.action)}
      onCancel={() => useAppStore.getState().clearPendingSecretScan()}
      onConfirm={() => {
        void dispatcher.confirmPendingSecretScan();
      }}
    />
  );
}
