// 05 reserve D (fifth cut): real-recording candidate catalog for the 7
// recording-registry slots. Checked 2026-12-21 against public listings.
// No candidate passed primary-page license verification this round, so
// ENTRIES is empty and all 7 slots are explicit gaps; getPlayable()
// stays null until a human checks the primary license page, downloads
// and hashes the file. Synthetic fallbacks are
// labelled synthetic, never historical. Candidates whose license version
// could not be verified are listed under NOT_REGISTERED with the reason
// instead of being registered under a guessed SPDX id.
// D2 (sixth cut, 2026-12-21): primary-page check attempted for
// XC1079945/XC1089033/XC984135/XC432936 — xeno-canto.org answered with
// an Anubis bot-verification page (no license text reachable) and API
// v2 returns "no longer available" (v3 needs a key we do not hold).
// Secondary listings still say XC1079945=public domain/CC0 and the
// others CC BY-SA without version; neither is primary evidence, so
// nothing is registered and all 7 slots remain explicit gaps.
// candidateState() encodes the only path to registration:
// unverified -> license-verified (primary page, exact SPDX) ->
// downloaded-hashed (sha256) -> registrable. Any missing step fails
// closed; synthetic stays labelled non-historical.
(function (global) {
  'use strict';
  var ENTRIES = [];
  var NOT_REGISTERED = [
    { slot: 'goose_call',
      candidate: 'xeno-canto XC1079945 (Sonothèque ADVL, France, Anser albifrons flight call)',
      reason: 'CC0 seen only on secondary listings, primary xeno-canto page not yet checked; no download/sha256/recordedAt - register only after primary-page verification' },
    { slot: 'goose_call', candidate: 'xeno-canto XC1089033 (Robert Petersen, Sweden, flight call)',
      reason: 'listing says CC BY-SA without version; SPDX version must not be guessed' },
    { slot: 'goose_call', candidate: 'xeno-canto XC984135 / XC432936',
      reason: 'listing says CC BY-SA without version; same as above' },
    { slot: 'wing_flap', candidate: null,
      reason: 'no license-verifiable wing-flap recording found this round; gap, synthetic only if labelled' },
    { slot: 'forest_ambience', candidate: null,
      reason: 'no license-verifiable source checked this round; gap' },
    { slot: 'lake_ambience', candidate: null,
      reason: 'no license-verifiable source checked this round; gap' },
    { slot: 'farmland_ambience', candidate: null,
      reason: 'no license-verifiable source checked this round; gap' },
    { slot: 'wind', candidate: null,
      reason: 'no license-verifiable source checked this round; gap' },
    { slot: 'stream', candidate: null,
      reason: 'no license-verifiable source checked this round; gap' },
  ];
  var PRIMARY_CHECKS = [
    { candidate: 'XC1079945', checkedAt: '2026-12-21',
      primaryPage: 'blocked: Anubis bot-verification, no license text',
      primaryUrl: 'https://xeno-canto.org/1079945', httpStatus: null,
      httpNote: 'challenge page served instead of recording page; status code not recorded this round',
      api: 'v2 discontinued; v3 requires key (not held)',
      secondaryClaim: 'public domain / CC0 (secondary listings only)',
      state: 'unverified' },
    { candidate: 'XC1089033', checkedAt: '2026-12-21',
      primaryPage: 'blocked: Anubis bot-verification, no license text',
      primaryUrl: 'https://xeno-canto.org/1089033', httpStatus: null,
      httpNote: 'challenge page served instead of recording page; status code not recorded this round',
      api: 'v2 discontinued; v3 requires key (not held)',
      secondaryClaim: 'CC BY-SA, version unstated (secondary listings only)',
      state: 'unverified' },
    { candidate: 'XC984135', checkedAt: '2026-12-21',
      primaryPage: 'blocked: Anubis bot-verification, no license text',
      primaryUrl: 'https://xeno-canto.org/984135', httpStatus: null,
      httpNote: 'challenge page served instead of recording page; status code not recorded this round',
      api: 'v2 discontinued; v3 requires key (not held)',
      secondaryClaim: 'CC BY-SA, version unstated (secondary listings only)',
      state: 'unverified' },
    { candidate: 'XC432936', checkedAt: '2026-12-21',
      primaryPage: 'blocked: Anubis bot-verification, no license text',
      primaryUrl: 'https://xeno-canto.org/432936', httpStatus: null,
      httpNote: 'challenge page served instead of recording page; status code not recorded this round',
      api: 'v2 discontinued; v3 requires key (not held)',
      secondaryClaim: 'CC BY-SA, version unstated (secondary listings only)',
      state: 'unverified' },
  ];
  var SPDX_OK = /^(CC0-1\.0|CC-BY-(3\.0|4\.0)|CC-BY-SA-(3\.0|4\.0)|CC-BY-NC-4\.0|CC-BY-NC-SA-4\.0)$/;
  // Evidence gate: exact SPDX from the primary page + attribution +
  // downloaded file sha256. Secondary claims never satisfy this.
  function candidateState(ev) {
    ev = ev || {};
    var missing = [];
    var licenseOk = SPDX_OK.test(ev.license || '');
    if (ev.primaryPageChecked !== true) missing.push('primaryPageChecked');
    var dateOk = typeof ev.checkedAt === 'string' &&
      ev.checkedAt <= new Date().toISOString().slice(0, 10) &&
      /^\d{4}-\d{2}-\d{2}$/.test(ev.checkedAt) &&
      !isNaN(Date.parse(ev.checkedAt + 'T00:00:00Z')) &&
      new Date(ev.checkedAt + 'T00:00:00Z').toISOString()
        .slice(0, 10) === ev.checkedAt;
    if (!dateOk) missing.push('checkedAt (real calendar date)');
    if (typeof ev.primarySnapshotRef !== 'string' ||
        ev.primarySnapshotRef.trim().length < 12 ||
        !/^(https:\/\/|archive:)/.test(ev.primarySnapshotRef.trim()) ||
        /(blocked|anubis|challenge)/i.test(ev.primarySnapshotRef))
      missing.push('primarySnapshotRef (archived primary page evidence, >=12 chars)');
    if (!licenseOk)
      missing.push('license (exact SPDX from primary page, version not guessed)');
    if (typeof ev.attribution !== 'string' || !ev.attribution.trim())
      missing.push('attribution');
    if (typeof ev.recordedAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(ev.recordedAt) ||
        isNaN(Date.parse(ev.recordedAt + 'T00:00:00Z')) ||
        new Date(ev.recordedAt + 'T00:00:00Z').toISOString()
          .slice(0, 10) !== ev.recordedAt ||
        ev.recordedAt > new Date().toISOString().slice(0, 10))
      missing.push('recordedAt (real calendar date)');
    var shaOk = typeof ev.sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(ev.sha256) &&
      !/^(.)\1{63}$/.test(ev.sha256) &&
      ![1,2,4,8,16,32].some(function (n) {
        return ev.sha256 === ev.sha256.slice(0, n).repeat(64 / n); }) &&
      new Set(ev.sha256).size >= 8;
    if (!shaOk)
      missing.push('sha256 (downloaded file; placeholder/repeated rejected)');
    // State ladder: unverified -> license-verified (primary page +
    // exact SPDX + attribution) -> downloaded-hashed -> registrable.
    // A version-less license never reaches license-verified.
    var state = 'unverified';
    var snapshotOk = typeof ev.primarySnapshotRef === 'string' &&
      ev.primarySnapshotRef.trim().length >= 12 &&
      /^(https:\/\/|archive:)/.test(ev.primarySnapshotRef.trim()) &&
      !/(blocked|anubis|challenge)/i.test(ev.primarySnapshotRef);
    if (ev.primaryPageChecked === true && dateOk && snapshotOk &&
        licenseOk &&
        typeof ev.attribution === 'string' && ev.attribution.trim())
      state = 'license-verified';
    if (state === 'license-verified' && shaOk)
      state = 'downloaded-hashed';
    if (/-NC-/.test(ev.license || '') &&
        ev.nonCommercialUseAcknowledged !== true)
      missing.push('nonCommercialUseAcknowledged (NC license: V1 use must be confirmed non-commercial)');
    if (/-SA-/.test(ev.license || '') &&
        ev.shareAlikeAcknowledged !== true)
      missing.push('shareAlikeAcknowledged (SA license obligations)');
    if (!missing.length) state = 'registrable';
    return { state: state, registrable: missing.length === 0,
             missing: missing,
             nonCommercial: /-NC-/.test(ev.license || ''),
             shareAlike: /-SA-/.test(ev.license || '') };
  }
  // D3 (seventh cut, 2026-12-21): alternative legal source verified on
  // Wikimedia Commons primary file page + Commons API extmetadata:
  // XC96532 greater white-fronted goose flock flyover, recordist
  // Jonathon Jongsma, recorded 2012-03-10, CC BY-SA 3.0
  // (LicenseShortName/UsageTerms/LicenseUrl in extmetadata), file
  // 323115 bytes, Commons sha1 matches downloaded file, sha256 below.
  // SA obligations not yet acknowledged for V1, so it is NOT in
  // ENTRIES and goose_call stays a gap until shareAlikeAcknowledged.
  var D3_VERIFIED_CANDIDATE = Object.freeze({
    slot: 'goose_call', candidate: 'XC96532 via Wikimedia Commons',
    primaryPageChecked: true, checkedAt: '2026-12-21',
    primarySnapshotRef: 'https://commons.wikimedia.org/wiki/File:Anser_albifrons_-_Greater_White-fronted_Goose_-_XC96532.ogg',
    license: 'CC-BY-SA-3.0',
    attribution: 'Jonathon Jongsma, XC96532, CC BY-SA 3.0, via Wikimedia Commons / xeno-canto',
    recordedAt: '2012-03-10',
    sha256: '500d34f2c0de10ca4449f802f7a34755ca1d0a1f757cd001ef41aeb884d7504a',
    bytes: 323115, shareAlikeAcknowledged: false,
  });
  function registerInto(registryModule) {
    return registryModule.createRegistry(ENTRIES.slice());
  }
  ENTRIES.forEach(function (e) { Object.freeze(e); });
  NOT_REGISTERED.forEach(function (e) { Object.freeze(e); });
  PRIMARY_CHECKS.forEach(function (e) { Object.freeze(e); });
  var api = { ENTRIES: Object.freeze(ENTRIES),
              NOT_REGISTERED: Object.freeze(NOT_REGISTERED),
              PRIMARY_CHECKS: Object.freeze(PRIMARY_CHECKS),
              candidateState: candidateState,
              D3_VERIFIED_CANDIDATE: D3_VERIFIED_CANDIDATE,
              registerInto: registerInto };
  global.TidalRecordingCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
