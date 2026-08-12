const axios = require('axios');

class ProassistClient {
  constructor() {
    this.apiUrl = process.env.PROASSIST_API_URL || 'https://api.proassist.pl';
    this.username = process.env.PROASSIST_USERNAME;
    this.apiKey = process.env.PROASSIST_API_KEY;
    this.token = null;
    this.refreshToken = null;
    this.tokenExpiresAt = null; 
  }

  async authenticate() {
    try {
      if (this.token && this.tokenExpiresAt && new Date() < this.tokenExpiresAt) {
        return this.token;
      }

      if (this.refreshToken) {
        try {
          const response = await axios.post(`${this.apiUrl}/api/token/refresh`, {
            refreshToken: this.refreshToken
          });
          if (response.data && response.data.token) {
            this.token = response.data.token;
            this.refreshToken = response.data.refreshToken || this.refreshToken;
            this.tokenExpiresAt = new Date(Date.now() + 55 * 60 * 1000); 
            return this.token;
          }
        } catch (refreshErr) {
          console.error('Proassist refresh token failed, trying full login:', refreshErr.message);
        }
      }

      const response = await axios.post(`${this.apiUrl}/api/auth`, {
        username: this.username,
        apiKey: this.apiKey
      });

      if (response.data && response.data.token) {
        this.token = response.data.token;
        this.refreshToken = response.data.refreshToken;
        this.tokenExpiresAt = new Date(Date.now() + 55 * 60 * 1000);
        return this.token;
      } else {
        throw new Error('No token returned from Proassist');
      }
    } catch (error) {
      console.error('Proassist Authentication Error:', error.response?.data || error.message);
      throw new Error('Failed to authenticate with Proassist API');
    }
  }

  async request(method, endpoint, data = null, params = null, extraHeaders = null) {
    const token = await this.authenticate();

        try {
      const config = {
        method,
        url: `${this.apiUrl}${endpoint}`,
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          // Nadpisania na koncu - PATCH w tym API wymaga wlasnego typu tresci
          // (application/merge-patch+json), inaczej konczy sie odmowa 415.
          ...(extraHeaders || {})
        },
        params,
        data
      };

      const response = await axios(config);
      return response.data;
    } catch (error) {
      console.error(`Proassist API Error [${method} ${endpoint}]:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getSpecialists() {
    return this.request('GET', '/api/specialists');
  }

  async getSpecialistSchedule(specialistId, venueId, dateFrom, dateTo) {
    return this.request('GET', `/api/specialists/${specialistId}/schedule`, null, {
      venueId,
      dateFrom,
      dateTo
    });
  }

  async checkPatient(pesel, firstNameLetter, lastNameLetter) {
    return this.request('GET', '/api/patients/check', null, {
      pesel,
      firstNameLetter,
      lastNameLetter
    });
  }

  async createPatient(patientData) {
    return this.request('POST', '/api/patients', patientData);
  }

  async getPatientVisits(patientId, dateFrom) {
    return this.request('GET', `/api/patients/${patientId}/visits`, null, {
      dateFrom
    });
  }

  async createEdmRecord(edmRecordData) {
    return this.request('POST', '/api/edms', edmRecordData);
  }

  async getSpecialistServices(specialistId) {
    return this.request('GET', `/api/specialists/${specialistId}/services`);
  }

  // Rozszerzone dane uslug specjalisty: czas trwania i widelki cenowe.
  //
  // UWAGA: w tej odpowiedzi `id` to identyfikator PRZYPISANIA usluga-specjalista-placowka,
  // a nie samej uslugi - do wizyty (`services: [{id}]`) trzeba brac `servicesId`.
  // Pomylenie tych dwoch pol podpiela do wizyty nieistniejaca usluge.
  async getSpecialistServiceDetails(specialistId) {
    return this.request('GET', `/api/specialists/${specialistId}/services-details`);
  }

  async createVisit(visitData) {
    return this.request('POST', '/api/visits', visitData);
  }

  async updateVisit(visitId, visitData) {
    return this.request('PATCH', `/api/visits/${visitId}`, visitData, null, {
      'Content-Type': 'application/merge-patch+json'
    });
  }

  async getPatientPrescriptions(patientId, visitId = null) {
    const params = visitId ? { visitId } : {};
    return this.request('GET', `/api/patients/${patientId}/e-prescription`, null, params);
  }

  async getPatientEzlas(patientId, visitId = null) {
    const params = visitId ? { visitId } : {};
    return this.request('GET', `/api/patients/${patientId}/e-zla`, null, params);
  }
}

const proassistClient = new ProassistClient();
module.exports = proassistClient;
