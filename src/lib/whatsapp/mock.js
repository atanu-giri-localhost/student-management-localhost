/**
 * Mock WhatsApp OTP provider for local development and automated test suites.
 * Never incurs external API charges; never writes OTP values in production environments.
 */

/**
 * Create a mock WhatsApp OTP provider instance.
 *
 * @param {{
 *   environment?: string,
 *   onOtpSent?: (payload: { phoneNormalized: string, otpCode?: string, challengeId: string, expiryMinutes?: number, purpose?: string, keyPrefix?: string, messageText?: string }) => void,
 *   onMessageSent?: (payload: { phoneNormalized: string, challengeId: string, keyPrefix?: string, messageText?: string }) => void,
 * }} [options]
 */
export function createMockWhatsAppProvider(options = {}) {
  const { environment = 'development', onOtpSent, onMessageSent } = options;

  function maskPhone(phoneNormalized) {
    const value = String(phoneNormalized ?? '');
    if (value.length <= 6) return '••••';
    return `${value.slice(0, 4)}••••${value.slice(-3)}`;
  }

  return {
    name: 'MOCK',

    /**
     * Record a mock OTP or recovery dispatch without making external network requests
     * and without logging plaintext OTP or recovery codes.
     *
     * @param {{ phoneNormalized: string, otpCode?: string, challengeId: string, expiryMinutes?: number, purpose?: string, keyPrefix?: string, messageText?: string }} params
     * @returns {Promise<{ ok: boolean, providerJobId: string | null, status: string, errorCode?: string }>}
     */
    async sendOtp({ phoneNormalized, otpCode, challengeId, expiryMinutes, purpose, keyPrefix, messageText }) {
      const mockJobId = `mock_${challengeId}`;

      if (typeof onOtpSent === 'function') {
        onOtpSent({ phoneNormalized, otpCode, challengeId, expiryMinutes, purpose, keyPrefix, messageText });
      } else if (environment === 'development') {
        const masked = maskPhone(phoneNormalized);
        if (purpose === 'student_recovery') {
          console.info(`[SMS:MOCK_RECOVERY] Dispatched challenge ${challengeId} to ${masked} (keyPrefix=${keyPrefix || 'sms-rec-'})`);
        } else {
          console.info(`[SMS:MOCK_OTP] Dispatched challenge ${challengeId} to ${masked} (expires in ${expiryMinutes}m)`);
        }
      }

      return {
        ok: true,
        providerJobId: mockJobId,
        status: 'queued',
      };
    },

    /**
     * Record a mock plain-text message dispatch without logging message contents.
     *
     * @param {{ phoneNormalized: string, messageText: string, challengeId: string, keyPrefix?: string }} params
     * @returns {Promise<{ ok: boolean, providerJobId: string | null, status: string, errorCode?: string }>}
     */
    async sendMessageText({ phoneNormalized, messageText, challengeId, keyPrefix = 'sms-rec-' }) {
      const mockJobId = `mock_${challengeId}`;

      if (typeof onMessageSent === 'function') {
        onMessageSent({ phoneNormalized, messageText, challengeId, keyPrefix });
      } else if (environment === 'development') {
        const masked = maskPhone(phoneNormalized);
        console.info(`[SMS:MOCK_MESSAGE] Dispatched challenge ${challengeId} to ${masked} (keyPrefix=${keyPrefix})`);
      }

      return {
        ok: true,
        providerJobId: mockJobId,
        status: 'queued',
      };
    },

    /**
     * Report mock WhatsApp socket session health.
     */
    async checkSessionStatus() {
      return {
        ok: true,
        connected: true,
        state: 'mock_ready',
      };
    },
  };
}
