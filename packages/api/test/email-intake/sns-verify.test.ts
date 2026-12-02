/**
 * SNS signature checks (EP-29-S2 AC3) with a node:crypto key pair and a fake certificate fetcher;
 * no call reaches AWS.
 */
import { describe, expect, it } from 'vitest';
import { httpsCertFetcher, isSnsUrl, verifySnsMessage } from '../../src/email-intake/sns-verify.js';
import { fakeCertFetcher, otherKey, sesReceivedMessage, signSns, snsNotification, snsSubscription, TOPIC_ARN } from './email-test-helpers.js';
const verify = (body: unknown, topicArn = TOPIC_ARN) => {
  const certs = fakeCertFetcher();
  return verifySnsMessage(body, { topicArn, fetchCert: certs.fetchCert });
};
describe('verifySnsMessage', () => {
  it.each(['1', '2'] as const)('accepts a notification and a subscription confirmation signed with SignatureVersion %s', async (version) => {
    for (const fields of [snsNotification(sesReceivedMessage()), snsSubscription()]) {
      const result = await verify(signSns(fields, { version }));
      expect(result).toMatchObject({ ok: true, message: { Type: fields.Type, MessageId: fields.MessageId } });
    }
  });
  it('accepts a notification without a Subject (it is then left out of the signed string)', async () => {
    const { Subject: _none, ...fields } = snsNotification(sesReceivedMessage());
    expect((await verify(signSns(fields))).ok).toBe(true);
  });
  it('refuses a changed body, another key, a missing signature and an unknown version', async () => {
    const good = signSns(snsNotification(sesReceivedMessage()));
    expect(await verify({ ...good, Message: good.Message.replace('ses-0001', 'ses-0002') })).toEqual({ ok: false, reason: 'wrong signature' });
    expect(await verify(signSns(snsNotification(sesReceivedMessage()), { key: otherKey }))).toEqual({ ok: false, reason: 'wrong signature' });
    expect(await verify({ ...good, Signature: 'bm90IGEgc2lnbmF0dXJl' })).toEqual({ ok: false, reason: 'wrong signature' });
    const { Signature: _s, ...unsigned } = good;
    expect(await verify(unsigned)).toEqual({ ok: false, reason: 'no signature' });
    expect(await verify({ ...good, SignatureVersion: '3' })).toEqual({ ok: false, reason: 'unknown signature version' });
  });
  it('refuses a certificate URL off the SNS hosts without fetching it', async () => {
    for (const certUrl of [
      'https://sns.ap-south-1.amazonaws.com.evil.example/cert.pem',
      'https://evil.example/sns.ap-south-1.amazonaws.com/cert.pem',
      'http://sns.ap-south-1.amazonaws.com/cert.pem',
      'https://sns.ap-south-1.amazonaws.com/cert.txt',
      'not a url',
    ]) {
      const certs = fakeCertFetcher();
      const result = await verifySnsMessage(signSns(snsNotification(sesReceivedMessage()), { certUrl }), {
        topicArn: TOPIC_ARN,
        fetchCert: certs.fetchCert,
      });
      expect(result).toEqual({ ok: false, reason: 'certificate URL not allowed' });
      expect(certs.urls).toEqual([]);
    }
  });
  it('refuses another topic, a body that is not an SNS message, and a certificate that cannot be fetched', async () => {
    const good = signSns(snsNotification(sesReceivedMessage()));
    expect(await verify(good, 'arn:aws:sns:ap-south-1:123456789012:other-topic')).toEqual({ ok: false, reason: 'wrong topic' });
    for (const body of [undefined, null, [], 'text', { Type: 'UnsubscribeConfirmation' }, { ...good, Message: undefined }]) {
      expect(await verify(body)).toEqual({ ok: false, reason: 'not an SNS notification' });
    }
    const failing = await verifySnsMessage(good, {
      topicArn: TOPIC_ARN,
      fetchCert: async () => {
        throw new Error('timeout');
      },
    });
    expect(failing).toEqual({ ok: false, reason: 'certificate not fetched' });
  });
  it('isSnsUrl takes https on sns.<region>.amazonaws.com only', () => {
    expect(isSnsUrl('https://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription')).toBe(true);
    expect(isSnsUrl('https://sns.ap-south-1.amazonaws.com/x.pem', true)).toBe(true);
    expect(isSnsUrl('https://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription', true)).toBe(false);
    expect(isSnsUrl('https://s3.ap-south-1.amazonaws.com/x.pem', true)).toBe(false);
  });
});
describe('httpsCertFetcher', () => {
  it('fetches each certificate URL once with a timeout and fetches again after a failure', async () => {
    const calls: Array<{ url: string; signal: unknown }> = [];
    let fail = true;
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, signal: init?.signal });
      if (fail) return new Response('no', { status: 503 });
      return new Response('-----BEGIN CERTIFICATE-----');
    }) as typeof fetch;
    const fetchCert = httpsCertFetcher({ fetch: fakeFetch });
    const url = 'https://sns.ap-south-1.amazonaws.com/cert.pem';
    await expect(fetchCert(url)).rejects.toThrow('SNS answered 503');
    fail = false;
    expect(await fetchCert(url)).toBe('-----BEGIN CERTIFICATE-----');
    expect(await fetchCert(url)).toBe('-----BEGIN CERTIFICATE-----');
    expect(calls.map((c) => c.url)).toEqual([url, url]);
    expect(calls[0].signal).toBeInstanceOf(AbortSignal);
  });
});
