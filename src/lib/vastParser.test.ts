import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VAST_TAG_URL,
  parseVastXml,
  parseVastTimeToSeconds,
  selectBestMediaFile,
  fetchAndResolveVast,
} from './vastParser.ts';

test('VAST_TAG_URL points to the configured ExoClick VAST zone 6114984', () => {
  assert.equal(VAST_TAG_URL, 'https://s.magsrv.com/v1/vast.php?idz=6114984');
});

test('parseVastTimeToSeconds parses HH:MM:SS and percentage skip offsets', () => {
  assert.equal(parseVastTimeToSeconds('00:00:05'), 5);
  assert.equal(parseVastTimeToSeconds('00:01:30.5'), 90.5);
  assert.equal(parseVastTimeToSeconds('25%', 20), 5);
  assert.equal(parseVastTimeToSeconds(''), null);
});

test('fetchAndResolveVast follows Wrapper hops and merges Impressions, TrackingEvents, and ClickTracking', async () => {
  const wrapperXml = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="3.0">
  <Ad id="6294512">
    <Wrapper>
      <AdSystem>ExoClick</AdSystem>
      <VASTAdTagURI><![CDATA[https://downstream.example.com/inline.xml]]></VASTAdTagURI>
      <Impression><![CDATA[https://s.magsrv.com/imp-wrapper]]></Impression>
      <Creatives>
        <Creative>
          <Linear skipoffset="00:00:05">
            <TrackingEvents>
              <Tracking event="start"><![CDATA[https://s.magsrv.com/start-wrapper]]></Tracking>
              <Tracking event="complete"><![CDATA[https://s.magsrv.com/complete-wrapper]]></Tracking>
            </TrackingEvents>
            <VideoClicks>
              <ClickTracking><![CDATA[https://s.magsrv.com/click-wrapper]]></ClickTracking>
            </VideoClicks>
          </Linear>
        </Creative>
      </Creatives>
    </Wrapper>
  </Ad>
</VAST>`;

  const inlineXml = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="3.0">
  <Ad id="999">
    <InLine>
      <Impression><![CDATA[https://downstream.example.com/imp-inline]]></Impression>
      <Creatives>
        <Creative>
          <Linear>
            <Duration>00:00:15</Duration>
            <TrackingEvents>
              <Tracking event="start"><![CDATA[https://downstream.example.com/start-inline]]></Tracking>
              <Tracking event="midpoint"><![CDATA[https://downstream.example.com/mid-inline]]></Tracking>
            </TrackingEvents>
            <VideoClicks>
              <ClickThrough><![CDATA[https://advertiser.example.com/landing]]></ClickThrough>
              <ClickTracking><![CDATA[https://downstream.example.com/click-inline]]></ClickTracking>
            </VideoClicks>
            <MediaFiles>
              <MediaFile delivery="progressive" type="application/javascript" width="640" height="360"><![CDATA[https://cdn.example.com/vpaid.js]]></MediaFile>
              <MediaFile delivery="progressive" type="video/mp4" width="640" height="360" bitrate="800"><![CDATA[https://cdn.example.com/ad-640.mp4]]></MediaFile>
              <MediaFile delivery="progressive" type="video/webm" width="1280" height="720" bitrate="1200"><![CDATA[https://cdn.example.com/ad-720.webm]]></MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;

  const mockFetch = async (url: string) => {
    if (url === VAST_TAG_URL) {
      return new Response(wrapperXml, { status: 200 });
    }
    if (url === 'https://downstream.example.com/inline.xml') {
      return new Response(inlineXml, { status: 200 });
    }
    return new Response('', { status: 404 });
  };

  const resolved = await fetchAndResolveVast(VAST_TAG_URL, {
    fetchFn: mockFetch as unknown as typeof fetch,
  });

  assert.ok(resolved, 'Expected VAST ad to resolve through Wrapper -> InLine');
  assert.equal(resolved.adId, '6294512');
  assert.equal(resolved.mediaFile.url, 'https://cdn.example.com/ad-640.mp4');
  assert.equal(resolved.durationSeconds, 15);
  assert.equal(resolved.skipOffsetSeconds, 5);
  assert.equal(resolved.clickThrough, 'https://advertiser.example.com/landing');
  assert.deepEqual(resolved.impressions, [
    'https://s.magsrv.com/imp-wrapper',
    'https://downstream.example.com/imp-inline',
  ]);
  assert.deepEqual(resolved.clickTracking, [
    'https://s.magsrv.com/click-wrapper',
    'https://downstream.example.com/click-inline',
  ]);
  assert.deepEqual(resolved.trackingEvents.start, [
    'https://s.magsrv.com/start-wrapper',
    'https://downstream.example.com/start-inline',
  ]);
  assert.deepEqual(resolved.trackingEvents.midpoint, [
    'https://downstream.example.com/mid-inline',
  ]);

  const parsedInline = parseVastXml(inlineXml);
  assert.ok(parsedInline);
  const picked = selectBestMediaFile(parsedInline.mediaFiles, 640);
  assert.equal(picked?.type, 'video/mp4');
});
