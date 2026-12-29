import { TestBed } from '@angular/core/testing';

import { VoiceDock } from './voice-dock';

describe('voice dock', () => {
  it('says voice is not built when pressed', async () => {
    const fixture = TestBed.createComponent(VoiceDock);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const note = host.querySelector<HTMLElement>('#voice-note')!;

    expect(note.hidden).toBe(true);
    host.querySelector('button')!.click();
    await fixture.whenStable();

    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('not built yet');
  });
});
