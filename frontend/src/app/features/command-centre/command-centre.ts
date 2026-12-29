import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SessionStore } from '../../core/auth/session';

@Component({
  selector: 'app-command-centre',
  imports: [RouterLink],
  templateUrl: './command-centre.html',
})
export class CommandCentre {
  protected readonly me = inject(SessionStore).me;
}
