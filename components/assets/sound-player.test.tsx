import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SoundPlayer } from './sound-player';

describe('SoundPlayer', () => {
  it('plays the original file with the browser controls, labelled with the title', () => {
    render(<SoundPlayer src="https://cdn.test/slimshot/audio/a1.mp3" title="Rain" />);
    const audio = screen.getByLabelText('Play Rain') as HTMLAudioElement;
    expect(audio.tagName).toBe('AUDIO');
    expect(audio).toHaveAttribute('src', 'https://cdn.test/slimshot/audio/a1.mp3');
    expect(audio).toHaveAttribute('controls');
    // Nothing downloads until the owner presses play.
    expect(audio).toHaveAttribute('preload', 'none');
  });
});
