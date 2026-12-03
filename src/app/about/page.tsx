import Link from 'next/link';
import { CheckCircle2, Lock, ShieldCheck, Users } from 'lucide-react';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <div className="overflow-hidden rounded-2xl border border-border bg-white">
        <div className="grid grid-cols-1 md:grid-cols-2">
          <div className="p-8">
            <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
              Campus First. Expand Later.
            </p>
            <h1 className="mt-2 text-3xl font-extrabold text-ink">
              About DIU Marketplace
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              DIU Marketplace is a campus-first discovery and direct-contact platform built for Daffodil International University students. Students discover shops and listings online, then connect directly with sellers to inspect items on campus.
            </p>
            <div className="mt-6 flex gap-3">
              <Link href="/discover">
                <Button>Explore Listings</Button>
              </Link>
              <Link href="/auth/register">
                <Button variant="secondary">Verify & Join</Button>
              </Link>
            </div>
          </div>
          <div className="relative min-h-[220px] bg-subtle">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/diu-campus-building.png"
              alt="DIU Campus Building"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardBody className="space-y-2 p-6">
            <ShieldCheck className="h-6 w-6 text-emerald-600" />
            <h2 className="text-base font-bold text-ink">Separate Identity & DIU Eligibility</h2>
            <p className="text-sm text-ink-muted">
              Verifying an email address proves email control only. Shop ownership and team membership require an active verified DIU student eligibility decision.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-2 p-6">
            <Users className="h-6 w-6 text-brand-600" />
            <h2 className="text-base font-bold text-ink">Controlled Team & Succession</h2>
            <p className="text-sm text-ink-muted">
              Each student may own one shop at a time, invite Managers and Editors, require Owner/Manager approval on Editor revisions, and transfer ownership within a 60-day graduation grace period.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-2 p-6">
            <Lock className="h-6 w-6 text-sky-600" />
            <h2 className="text-base font-bold text-ink">Fail-Closed Media & Privacy</h2>
            <p className="text-sm text-ink-muted">
              Uploaded images land in private quarantine and must pass format validation and malware scanning before public exposure. Seller analytics use daily aggregates with zero visitor tracking profiles.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-2 p-6">
            <CheckCircle2 className="h-6 w-6 text-amber-600" />
            <h2 className="text-base font-bold text-ink">Direct Contact — No Middleman</h2>
            <p className="text-sm text-ink-muted">
              By design, DIU Marketplace excludes carts, online checkout, payment processing, refunds, courier delivery, and stock-quantity ledgers.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
