import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Text } from 'react-native';

import { CommitField, Toast } from '../src/components/ui';

describe('CommitField', () => {
  it('saves what was typed when the field loses focus (the web has no onEndEditing)', async () => {
    const onCommit = jest.fn();
    await render(<CommitField value="" onCommit={onCommit} accessibilityLabel="Total budget" />);
    const input = screen.getByLabelText('Total budget');
    await fireEvent.changeText(input, '150');
    expect(onCommit).not.toHaveBeenCalled();
    await fireEvent(input, 'blur', { nativeEvent: {} });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('150');
  });

  it('saves on submit and does not repeat an unchanged value', async () => {
    const onCommit = jest.fn();
    await render(<CommitField value="Ana" onCommit={onCommit} accessibilityLabel="Name" />);
    const input = screen.getByLabelText('Name');
    await fireEvent(input, 'blur', { nativeEvent: {} });
    expect(onCommit).not.toHaveBeenCalled();
    await fireEvent.changeText(input, 'Ana B');
    await fireEvent(input, 'submitEditing', { nativeEvent: { text: 'Ana B' } });
    await fireEvent(input, 'blur', { nativeEvent: {} });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('Ana B');
  });

  it('follows the saved value when it changes from outside', async () => {
    const { rerender } = await render(<CommitField value="1" onCommit={jest.fn()} accessibilityLabel="Amount" />);
    await rerender(<CommitField value="2" onCommit={jest.fn()} accessibilityLabel="Amount" />);
    expect(screen.getByLabelText('Amount').props.value).toBe('2');
  });
});

describe('Toast', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('goes away by itself after a few seconds', async () => {
    const onDismiss = jest.fn();
    await render(<Toast message="Removed Café" onDismiss={onDismiss} ms={5000} />);
    expect(screen.getByText('Removed Café')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(5001);
    });
    expect(onDismiss).toHaveBeenCalled();
  });

  it('offers Undo and dismisses after it is used', async () => {
    const onAction = jest.fn();
    const onDismiss = jest.fn();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<Toast message="Removed Café" actionLabel="Undo" onAction={onAction} onDismiss={onDismiss} />);
    await user.press(screen.getByText('Undo'));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders nothing without a message', async () => {
    await render(
      <>
        <Toast onDismiss={jest.fn()} />
        <Text>other</Text>
      </>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
