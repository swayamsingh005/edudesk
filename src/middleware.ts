import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Refreshes the Supabase session cookie on every request and keeps
 * unauthenticated visitors out of the application area.
 *
 * This is a convenience, not the security boundary: the real boundary is
 * Row Level Security in the database. If this middleware were removed
 * entirely, a signed-out visitor would still read nothing (mandatory
 * security scenario 8).
 */
const PUBLIC_PREFIXES = ['/', '/login', '/invite', '/site', '/privacy', '/auth'];

function isPublic(pathname: string): boolean {
  if (pathname === '/') return true;
  return PUBLIC_PREFIXES.some((p) => p !== '/' && pathname.startsWith(p));
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    // An API route answers with a status code. Redirecting it to an HTML
    // sign-in page would hand a caller a 307 and a login form where it
    // expected JSON, so route handlers are left to return 401 themselves.
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    const signIn = request.nextUrl.clone();
    signIn.pathname = '/login';
    signIn.searchParams.set('next', pathname);
    return NextResponse.redirect(signIn);
  }

  // Security headers for every response. /preview/[instituteId] is the
  // one deliberate exception: the owner's website-settings page embeds
  // it in a same-origin iframe to show a live preview of their draft
  // site, so it gets `frame-ancestors 'self'` instead of a flat DENY.
  // Everything else keeps the stricter header — there is no other
  // legitimate reason for any page here to be framed.
  if (pathname.startsWith('/preview/')) {
    response.headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  } else {
    response.headers.set('X-Frame-Options', 'DENY');
  }
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
};
