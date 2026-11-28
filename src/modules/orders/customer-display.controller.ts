import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CustomerDisplayEventsService } from './customer-display-events.service';

@Controller('customer-display')
export class CustomerDisplayController {
  constructor(private readonly displayEvents: CustomerDisplayEventsService) {}

  @Sse('events')
  events(): Observable<MessageEvent> {
    return this.displayEvents.stream();
  }
}
