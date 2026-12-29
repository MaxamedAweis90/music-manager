import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChangePasswordForm } from '../src/components/settings/ChangePasswordForm';
import { errorResponse, jsonResponse, parseBody, renderWithProviders } from './testUtils';

describe('change password form', () => {
  it('validates locally, shows server errors, and confirms success', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      if (input === '/api/v1/auth/change-password' && init?.method === 'POST') {
        const body = parseBody<{ currentPassword: string; newPassword: string }>(init);
        if (body.currentPassword === 'wrong-password') {
          return errorResponse(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
        }
        return jsonResponse({ success: true });
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ChangePasswordForm />);

    const currentInput = screen.getByLabelText('Current password');
    const newInput = screen.getByLabelText('New password');
    const confirmInput = screen.getByLabelText('Confirm new password');
    const submit = screen.getByRole('button', { name: 'Change password' });

    await user.type(currentInput, 'wrong-password');
    await user.type(newInput, 'short');
    await user.type(confirmInput, 'short');
    await user.click(submit);
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 12 characters.');
    expect(fetchMock).not.toHaveBeenCalled();

    await user.clear(newInput);
    await user.type(newInput, 'a-new-long-password');
    await user.clear(confirmInput);
    await user.type(confirmInput, 'a-different-password');
    await user.click(submit);
    expect(screen.getByRole('alert')).toHaveTextContent('The new passwords do not match.');
    expect(fetchMock).not.toHaveBeenCalled();

    await user.clear(confirmInput);
    await user.type(confirmInput, 'a-new-long-password');
    await user.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect');

    await user.clear(currentInput);
    await user.type(currentInput, 'correct-horse-battery-staple');
    await user.click(submit);

    expect(
      await screen.findByText('Password changed. Other sessions were signed out.'),
    ).toBeInTheDocument();
    expect(currentInput).toHaveValue('');
    expect(newInput).toHaveValue('');
    expect(confirmInput).toHaveValue('');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
