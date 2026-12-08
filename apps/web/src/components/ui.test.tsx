import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Field, Modal, Confirm } from './ui';
import { STATE_LABEL } from '../lib/collab';
import { SYNC_STATES } from '@synclayer/shared';

describe('Field', () => {
  it('associates the label with its input (regression: unlabeled form controls)', () => {
    render(
      <Field label="Email">
        <input />
      </Field>,
    );
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });
  it('announces validation errors', () => {
    render(
      <Field label="Name" error="Required">
        <input />
      </Field>,
    );
    expect(screen.getByRole('alert').textContent).toBe('Required');
  });
});
describe('Modal', () => {
  it('is a labelled dialog that closes on Escape', () => {
    const close = vi.fn();
    render(
      <Modal open onClose={close} title="Edit">
        <input aria-label="x" />
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Edit' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalled();
  });
  it('renders nothing when closed', () => {
    render(
      <Modal open={false} onClose={() => {}} title="Hidden">
        x
      </Modal>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
describe('Confirm', () => {
  it('runs the action only after explicit confirmation', async () => {
    const act = vi.fn();
    const close = vi.fn();
    render(<Confirm open title="Delete" message="Sure?" onConfirm={act} onClose={close} confirmLabel="Delete" />);
    expect(act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await Promise.resolve();
    expect(act).toHaveBeenCalled();
  });
});
describe('sync status labels', () => {
  it('has distinct, honest wording for every state and never calls local-only data "synced"', () => {
    for (const s of SYNC_STATES) expect(STATE_LABEL[s]).toBeTruthy();
    expect(new Set(SYNC_STATES.map((s) => STATE_LABEL[s])).size).toBe(SYNC_STATES.length);
    expect(STATE_LABEL['saved-local']).not.toMatch(/sync/i);
    expect(STATE_LABEL.pending).toMatch(/pending/i);
  });
});

import { safeNext } from '../pages/auth';
describe('safeNext (open-redirect guard)', () => {
  it('allows same-origin paths only', () => {
    expect(safeNext('/w/1/p/2?task=3')).toBe('/w/1/p/2?task=3');
    for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '', null]) expect(safeNext(bad as string | null)).toBe('/workspaces');
  });
});
