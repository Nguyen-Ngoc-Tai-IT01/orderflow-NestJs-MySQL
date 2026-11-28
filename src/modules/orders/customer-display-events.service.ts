import { Injectable, MessageEvent } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';

export interface CustomerPaymentDisplay {
  code: string;
  amount: number;
  imageUrl?: string;
  configured: boolean;
  accountName?: string;
  accountNumber?: string;
  addInfo: string;
  orderLabel: string;
}

@Injectable()
export class CustomerDisplayEventsService {
  private readonly events = new Subject<MessageEvent>();
  private activePayment: CustomerPaymentDisplay | null = null;
  private completedPayment: { code: string; completedAt: number } | null = null;

  stream(): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      if (this.activePayment) {
        subscriber.next({ type: 'payment-required', data: this.activePayment });
      } else if (this.completedPayment && Date.now() - this.completedPayment.completedAt < 60_000) {
        subscriber.next({ type: 'payment-received', data: { code: this.completedPayment.code } });
      }
      const subscription = this.events.subscribe(subscriber);
      return () => subscription.unsubscribe();
    });
  }

  showPayment(payment: CustomerPaymentDisplay): void {
    this.activePayment = payment;
    this.completedPayment = null;
    this.events.next({ type: 'payment-required', data: payment });
  }

  paymentReceived(code: string): void {
    if (this.activePayment?.code === code) this.activePayment = null;
    this.completedPayment = { code, completedAt: Date.now() };
    this.events.next({ type: 'payment-received', data: { code } });
  }

  dismissPayment(code: string): void {
    if (this.activePayment?.code === code) this.activePayment = null;
    if (this.completedPayment?.code === code) this.completedPayment = null;
    this.events.next({ type: 'payment-dismissed', data: { code } });
  }
}
