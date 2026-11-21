import { makeFakeInviteSendLedger } from "./fake-invite-send-ledger";
import { describeInviteSendLedger } from "./invite-send-ledger.shared-suite";

describeInviteSendLedger("in-memory fake", async () => makeFakeInviteSendLedger());
