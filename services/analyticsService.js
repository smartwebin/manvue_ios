import { Platform } from 'react-native';

/**
 * Analytics Service for Meta App Events & Firebase Analytics (GA4 / Google Ads)
 * Handles centralized event tracking across the application.
 */
class AnalyticsService {
  constructor() {
    this.AppEventsLogger = null;
    this.firebaseAnalyticsModule = null;
    this.firebaseAnalyticsInstance = null;
    this.firebaseInitialized = false;
  }

  /**
   * Lazy load the Facebook SDK components
   */
  async _getSDK() {
    if (this.AppEventsLogger) return this.AppEventsLogger;

    try {
      const { AppEventsLogger } = await import('react-native-fbsdk-next');
      this.AppEventsLogger = AppEventsLogger;
      return AppEventsLogger;
    } catch (error) {
      console.warn('⚠️ Meta SDK not available:', error.message);
      return null;
    }
  }

  /**
   * Lazy load Firebase Analytics modular SDK (safe no-op if native module is unavailable, e.g. Expo Go)
   */
  async _getFirebaseAnalytics() {
    if (this.firebaseAnalyticsInstance && this.firebaseAnalyticsModule) {
      return {
        mod: this.firebaseAnalyticsModule,
        instance: this.firebaseAnalyticsInstance,
      };
    }

    try {
      const mod = await import('@react-native-firebase/analytics');
      const instance = mod.getAnalytics();
      this.firebaseAnalyticsModule = mod;
      this.firebaseAnalyticsInstance = instance;
      return { mod, instance };
    } catch (error) {
      if (__DEV__) {
        console.warn('⚠️ Firebase Analytics not available:', error.message);
      }
      return null;
    }
  }

  /**
   * Ensure Firebase Analytics collection is enabled on app launch
   * (Native FirebaseApp.configure() handles automatic `first_open` tracking in AppDelegate)
   */
  async initFirebaseAnalytics() {
    if (this.firebaseInitialized) return;

    const fb = await this._getFirebaseAnalytics();
    if (!fb) return;

    try {
      await fb.mod.setAnalyticsCollectionEnabled(fb.instance, true);
      this.firebaseInitialized = true;
      if (__DEV__) {
        console.log('✅ Firebase Analytics collection enabled');
      }
    } catch (error) {
      console.warn('⚠️ Firebase Analytics init warning:', error.message);
    }
  }

  /**
   * Sanitize an event name to match Firebase Analytics naming rules
   * (1-40 alphanumeric/underscore chars, starting with a letter)
   */
  _toFirebaseEventName(eventName) {
    const normalized = String(eventName || 'custom_event')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/^[^a-zA-Z]+/, 'e_');
    return normalized.slice(0, 40) || 'custom_event';
  }

  /**
   * Log a standard or custom event
   * @param {string} eventName - Standard event name or custom string
   * @param {Object} params - Optional parameters for the event
   */
  async logEvent(eventName, params = {}, options = { skipFirebase: false }) {
    const logger = await this._getSDK();
    if (logger) {
      try {
        if (__DEV__) {
          console.log(`📊 [Analytics] Logging event: ${eventName}`, params);
        }

        logger.logEvent(eventName, params);
      } catch (error) {
        console.error(`❌ [Analytics] Failed to log event ${eventName}:`, error);
      }
    }

    if (!options?.skipFirebase) {
      const fb = await this._getFirebaseAnalytics();
      if (fb) {
        try {
          await fb.mod.logEvent(
            fb.instance,
            this._toFirebaseEventName(eventName),
            params,
          );
        } catch (error) {
          if (__DEV__) {
            console.warn(`⚠️ [Firebase] Failed to log event ${eventName}:`, error.message);
          }
        }
      }
    }
  }

  /**
   * Standard Event: Completed Registration
   */
  async logRegistration(method = 'Email', userType = 'jobseeker') {
    const logger = await this._getSDK();
    if (logger) {
      this.logEvent(
        logger.AppEvents.CompletedRegistration,
        {
          [logger.AppEventParams.RegistrationMethod]: method,
          user_type: userType,
        },
        { skipFirebase: true },
      );
    }

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logSignUp(fb.instance, { method: String(method) });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log sign_up:', error.message);
        }
      }
    }
  }

  /**
   * Associate events with a specific user profile
   */
  async setUser(user) {
    const logger = await this._getSDK();
    if (logger) {
      if (user && user.user_id) {
        logger.setUserID(String(user.user_id));

        const userData = {};
        if (user.email) userData.email = user.email;
        if (user.first_name) userData.firstName = user.first_name;
        if (user.last_name) userData.lastName = user.last_name;
        if (user.phone) userData.phone = user.phone;

        if (Object.keys(userData).length > 0) {
          logger.setUserData(userData);
        }
      } else {
        logger.setUserID(null);
      }
    }

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        if (user && user.user_id) {
          await fb.mod.setUserId(fb.instance, String(user.user_id));
          if (user.user_type) {
            await fb.mod.setUserProperty(
              fb.instance,
              'user_type',
              String(user.user_type),
            );
          }
        } else {
          await fb.mod.setUserId(fb.instance, null);
        }
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to set user:', error.message);
        }
      }
    }
  }

  /**
   * Standard Event: Login
   */
  async logLogin(user, method = 'Email') {
    if (user) {
      await this.setUser(user);
    }

    this.logEvent(
      'Login',
      {
        method,
        user_type: user?.user_type || 'jobseeker',
      },
      { skipFirebase: true },
    );

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logLogin(fb.instance, { method: String(method) });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log login:', error.message);
        }
      }
    }
  }

  /**
   * Standard Event: View Content
   */
  async logViewContent(contentType, contentId, contentName, extra = {}) {
    const logger = await this._getSDK();
    if (logger) {
      this.logEvent(
        logger.AppEvents.ViewedContent,
        {
          [logger.AppEventParams.ContentType]: contentType,
          [logger.AppEventParams.ContentID]: String(contentId),
          content_name: contentName,
          ...extra,
        },
        { skipFirebase: true },
      );
    }

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logEvent(fb.instance, 'view_item', {
          content_type: String(contentType || ''),
          item_id: String(contentId || ''),
          item_name: String(contentName || ''),
        });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log view_item:', error.message);
        }
      }
    }
  }

  /**
   * Standard Event: Search
   */
  async logSearch(searchString, location = '') {
    const logger = await this._getSDK();
    if (logger) {
      this.logEvent(
        logger.AppEvents.Searched,
        {
          [logger.AppEventParams.SearchString]: searchString,
          location_search: location,
          [logger.AppEventParams.Success]: 1,
        },
        { skipFirebase: true },
      );
    }

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logSearch(fb.instance, {
          search_term: String(searchString || ''),
        });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log search:', error.message);
        }
      }
    }
  }

  /**
   * Standard Event: Submit Application (Custom for Job Portal)
   */
  async logSubmitApplication(jobId, jobTitle, companyName) {
    this.logEvent(
      'SubmitApplication',
      {
        job_id: String(jobId),
        job_title: jobTitle,
        company_name: companyName,
      },
      { skipFirebase: true },
    );

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logEvent(fb.instance, 'submit_application', {
          job_id: String(jobId || ''),
          job_title: String(jobTitle || ''),
          company_name: String(companyName || ''),
        });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log submit_application:', error.message);
        }
      }
    }
  }

  /**
   * Standard Event: Contact / Lead
   */
  async logLead(type, id, name) {
    const logger = await this._getSDK();
    if (logger) {
      this.logEvent(
        logger.AppEvents.Contact,
        {
          lead_type: type,
          lead_id: String(id),
          lead_name: name,
        },
        { skipFirebase: true },
      );
    }

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logEvent(fb.instance, 'generate_lead', {
          lead_type: String(type || ''),
          lead_id: String(id || ''),
          lead_name: String(name || ''),
        });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log generate_lead:', error.message);
        }
      }
    }
  }

  /**
   * Standard Event: Purchase / Subscribe
   */
  async logPurchase(amount, currency, planId, planName) {
    const logger = await this._getSDK();
    if (logger) {
      try {
        // Use logPurchase for monetary events
        logger.logPurchase(amount, currency, {
          plan_id: String(planId),
          plan_name: planName,
        });
      } catch (error) {
        console.error('❌ [Analytics] Failed to log purchase:', error);
      }
    }

    const fb = await this._getFirebaseAnalytics();
    if (fb) {
      try {
        await fb.mod.logPurchase(fb.instance, {
          value: Number(amount) || 0,
          currency: String(currency || 'USD'),
          items: [
            {
              item_id: String(planId || ''),
              item_name: String(planName || ''),
            },
          ],
        });
      } catch (error) {
        if (__DEV__) {
          console.warn('⚠️ [Firebase] Failed to log purchase:', error.message);
        }
      }
    }
  }
}

const analyticsService = new AnalyticsService();
export default analyticsService;
