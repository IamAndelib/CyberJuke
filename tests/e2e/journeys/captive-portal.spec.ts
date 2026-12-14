import { expect, test } from '../../fixtures';
import { fakeYt, homeSettled, laterPages, setVisibility, start, toNextPage, trackError, waitingForNetwork } from '../../helpers';

/**
 * A café's Wi-Fi with a login page: the phone says it's connected, but nothing gets through
 * until the page is passed. The backend stub drops every request (`offline`) while the
 * browser stays online, as the OS would report it.
 */

test('behind a Wi-Fi login page the list offers Retry, the music waits; once through, both come back on the next sign of a connection', async ({
  page,
  backend,
}) => {
  await start(page);
  const title = (await page.getByTestId('track-title').first().textContent())!.trim();
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const home = page.getByTestId('screen-home');
  const rows = home.getByTestId('track-row');
  const retry = home.getByRole('button', { name: 'Retry loading more' });
  await homeSettled(page, backend);
  const first = await rows.count();

  // Sitting down: the phone joins the café's Wi-Fi. The list's next page hits the portal.
  backend.failPages = true;
  await toNextPage(page, backend);
  await expect(retry).toBeVisible();
  // The device isn't offline, so no banner: the list alone says it couldn't get through.
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
  // Retry: the OS still says connected, the portal still answers nothing.
  const asked = laterPages(backend);
  await retry.click();
  await expect.poll(() => laterPages(backend)).toBeGreaterThan(asked);
  await expect(retry).toBeVisible();
  // The buffer runs out: native says the signal is lost, and waits.
  await fakeYt(page, 'stall');
  await trackError(page, { kind: 'network', resumes: true });
  await expect(page.getByTestId('toast')).toHaveText(`Signal lost. “${title}” picks up when you're back.`);
  await waitingForNetwork(page, true);
  await expect(page.getByTestId('mini-waiting')).toHaveText('Waiting for carrier…');

  // The login page is passed; the OS reports the connection again. No tap needed.
  backend.failPages = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => rows.count()).toBeGreaterThan(first);
  await waitingForNetwork(page, false);
  await fakeYt(page, 'resume');
  await expect(page.getByTestId('mini-waiting')).toHaveCount(0);
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('mini-title')).toHaveText(title);

  // The portal's session expires while the app is in the background; a list opened on the way
  // back fails. Logging in again, then returning to the app, is enough: it reloads.
  backend.failPages = true;
  const second = await rows.count();
  await toNextPage(page, backend);
  await expect(retry).toBeVisible();
  await setVisibility(page, 'hidden');
  backend.failPages = false;
  await setVisibility(page, 'visible');
  await expect.poll(() => rows.count()).toBeGreaterThan(second);
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
});
