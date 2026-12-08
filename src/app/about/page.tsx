import Link from 'next/link';
import { CheckCircle2, Lock, ShieldCheck, Users } from 'lucide-react';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <section className="aurora-hero retro-grid-dark overflow-hidden rounded-[22px] border border-roast text-[#FCF9F4] shadow-[0_22px_48px_-18px_rgba(26,18,14,0.45)]">
        <div className="grid grid-cols-1 items-center md:grid-cols-12">
          <div className="flex flex-col justify-center p-6 sm:p-10 md:col-span-6">
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#FCF9F4] sm:text-4xl">
              About{' '}
              <span className="font-editorial-serif font-semibold italic text-sand">
                DIU Marketplace
              </span>
            </h1>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-sand/95">
              DIU Marketplace is a campus-first discovery and direct-contact platform built for Daffodil International University students. Buyers discover active student-run shops online, then connect directly with sellers to inspect items on campus.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href="/discover">
                <Button variant="bronze" className="rounded-full px-5">Explore Listings</Button>
              </Link>
              <Link href="/auth/register">
                <Button className="glass-espresso rounded-full px-5 text-[#FCF9F4] hover:border-sand">Verify &amp; Join</Button>
              </Link>
              <span className="glass-espresso inline-flex w-fit rounded-full px-3.5 py-1 font-mono text-xs font-semibold uppercase tracking-wider text-sand">
                Campus First. Expand Later.
              </span>
            </div>
          </div>

          <div className="relative p-4 md:col-span-6 md:p-6">
            <div className="aspect-[16/9] overflow-hidden rounded-[16px] border border-sand/35">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/diu-campus-building.png"
                alt="DIU Campus Building"
                className="h-full w-full object-cover object-right"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="border-border">
          <CardBody className="space-y-2.5 p-6">
            <ShieldCheck className="h-6 w-6 text-emerald-700" />
            <h2 className="font-display text-lg font-bold text-ink">
              Separate Email &amp; DIU Student Eligibility
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              Verifying an email proves inbox ownership only. Opening a shop or joining a shop team requires an approved verified DIU student eligibility decision.
            </p>
          </CardBody>
        </Card>

        <Card className="border-border">
          <CardBody className="space-y-2.5 p-6">
            <Users className="h-6 w-6 text-brand-700" />
            <h2 className="font-display text-lg font-bold text-ink">
              Controlled Team &amp; Ownership Succession
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              Each student may own one shop at a time, invite Managers and Editors, require Owner or Manager approval on product updates, and transfer shop leadership cleanly when graduating.
            </p>
          </CardBody>
        </Card>

        <Card className="border-border">
          <CardBody className="space-y-2.5 p-6">
            <Lock className="h-6 w-6 text-sky-700" />
            <h2 className="font-display text-lg font-bold text-ink">
              Fail-Closed Media &amp; Anti-Doxxing Privacy
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              Uploaded product and shop photos pass format checks, metadata stripping, and safety scanning before public display. Shop locations allow public campus meetup spots only, never residential addresses.
            </p>
          </CardBody>
        </Card>

        <Card className="border-border">
          <CardBody className="space-y-2.5 p-6">
            <CheckCircle2 className="h-6 w-6 text-ink" />
            <h2 className="font-display text-lg font-bold text-ink">
              Direct Contact — No Middleman
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              By design, DIU Marketplace permanently excludes shopping carts, online checkout, payment processing, refunds, courier delivery, and stock-quantity ledgers.
            </p>
          </CardBody>
        </Card>
      </section>
    </div>
  );
}
