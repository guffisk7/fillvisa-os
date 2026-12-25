/**
 * answer-reuse.js - lets someone copy the details they already typed into one
 * form onto another (same name, address and birth details on an I-130, I-485,
 * I-765 and so on). Only empty boxes are filled, and only after the person
 * says whose details these are.
 */
(function (root) {
  "use strict";

  const address = (prefix, extra) => Object.assign({
    incare: `${prefix}incare_of_name`, street: `${prefix}street`, unit: prefix, number: `${prefix}number`, city: `${prefix}city`,
    state: `${prefix}state`, zip: `${prefix}zip`, province: `${prefix}province`, postal: `${prefix}postal_code`, country: `${prefix}country`
  }, extra);
  const names = (last, first, middle) => ({ last, first, middle });
  const body = { feet: "height_feet", inches: "height_inches", weight: "weight", eyes: "eye_color", hair: "hair_color" };
  const contact = prefix => ({ phone: `${prefix}telephone`, mobile: `${prefix}mobile`, email: `${prefix}email` });
  const sexRadios = prefix => ({ sexMale: `${prefix}male`, sexFemale: `${prefix}female` });

  /** One entry per person per page: storage key, page, and detail -> field id. */
  const PEOPLE = [
    { form: "ar-11", label: "AR-11", who: "you", key: "ar11", page: "form.html", map: { ...names("family_name", "given_name", "middle_name"), aNumber: "a_number", dob: "dob" } },
    { form: "g-1145", label: "G-1145", who: "you", key: "g1145", page: "form.html", map: { ...names("applicant_last_name", "applicant_first_name", "applicant_middle_name"), email: "email_address", mobile: "mobile_number" } },

    { form: "i-90", label: "I-90", who: "you", key: "i90-1", page: "info-about-you.html", map: { ...names("family_name", "given_name", "middle_name"), aNumber: "a_number", uscis: "uscis_online", ssn: "social_security", dob: "dob", birthCity: "city_of_birth", birthCountry: "country_of_birth", ...address("mailing_", { incare: "incare_of_name" }) } },
    { form: "i-90", label: "I-90", who: "you", key: "i90-3", page: "processing-info.html", map: body },
    { form: "i-90", label: "I-90", who: "you", key: "i90-5", page: "applicant-info.html", map: contact("applicant_") },

    { form: "i-765", label: "I-765", who: "you", key: "i765-2", page: "info-about-you.html", map: { ...names("family_name", "given_name", "middle_name"), aNumber: "a_number", uscis: "uscis_online", ssn: "social_security", dob: "dob", birthCity: "city_of_birth", birthCountry: "country_of_birth", citizenship: "citizen_country_1", ...sexRadios("sex_"), ...address("mailing_", { incare: "incare_of_name", province: undefined, postal: undefined, country: undefined }) } },
    { form: "i-765", label: "I-765", who: "you", key: "i765-3", page: "applicant-info.html", map: contact("applicant_") },

    { form: "i-485", label: "I-485", who: "you", key: "i485-1", page: "info-about-you.html", map: { ...names("last_name", "first_name", "middle_name"), aNumber: "a_number", uscis: "uscis_number", ssn: "ssn_number", dob: "dob", birthCity: "city_of_birth", birthCountry: "country_of_birth", citizenship: "country_of_citizenship", ...sexRadios("sex_") } },
    { form: "i-485", label: "I-485", who: "you", key: "i485-8", page: "biographic-info.html", map: body },
    { form: "i-485", label: "I-485", who: "you", key: "i485-10", page: "applicant-info.html", map: contact("applicant_") },

    { form: "n-400", label: "N-400", who: "you", key: "n400-2", page: "info-about-you.html", map: { ...names("last_name", "first_name", "middle_name"), aNumber: "a_number", uscis: "uscis_number", dob: "dob", birthCountry: "country_of_birth", citizenship: "country_of_citizenship", ...sexRadios("sex_") } },
    { form: "n-400", label: "N-400", who: "you", key: "n400-3", page: "bio-info.html", map: body },
    { form: "n-400", label: "N-400", who: "you", key: "n400-11", page: "applicant-info.html", map: contact("applicant_") },

    { form: "i-130", label: "I-130", who: "petitioner", key: "i130-2", page: "info-about-you.html", map: { ...names("lastname", "firstname", "middlename"), aNumber: "a_number", uscis: "uscis_number", ssn: "ssn_number", dob: "dob", birthCity: "city_birth", birthCountry: "country_birth", ...sexRadios("sex_"), ...address("mailing_", { incare: "mailing_incare", postal: "mailing_postal" }) } },
    { form: "i-130", label: "I-130", who: "petitioner", key: "i130-6", page: "petitioner-info.html", map: contact("petitioner_") },
    { form: "i-130", label: "I-130", who: "beneficiary", key: "i130-4", page: "beneficiary-info.html", map: { ...names("beneficiary_lastname", "beneficiary_firstname", "beneficiary_middlename"), aNumber: "beneficiary_a_number", uscis: "beneficiary_uscis_number", ssn: "beneficiary_ssn", dob: "beneficiary_dob", birthCity: "beneficiary_city", birthCountry: "beneficiary_country", ...sexRadios("beneficiary_") } },

    { form: "i-864", label: "I-864", who: "sponsor", key: "i864-2", page: "sponsor-info.html", map: { ...names("sponsor_last_name", "sponsor_first_name", "sponsor_middle_name"), aNumber: "sponsor_a_number", uscis: "sponsor_uscis_number", ssn: "sponsor_ssn", dob: "sponsor_dob", birthCountry: "sponsor_country_birth", ...address("sponsor_mailing_", { incare: "sponsor_mailing_incare_name", postal: "sponsor_mailing_postal" }) } },
    { form: "i-864", label: "I-864", who: "sponsor", key: "i864-8", page: "sponsor-signature.html", map: contact("sponsor_") },
    { form: "i-864", label: "I-864", who: "intending immigrant", key: "i864-3", page: "principal-immigrant-info.html", map: { ...names("principal_last_name", "principal_first_name", "principal_middle_name"), aNumber: "principal_a_number", uscis: "principal_uscis", dob: "principal_dob", citizenship: "principal_citizenship", phone: "principal_telephone", ...address("principal_mailing_", { incare: "principal_mailing_incare_name", postal: "principal_mailing_postal" }) } }
  ];

  const personId = entry => `${entry.form}|${entry.who}`;

  function read(storage, key) {
    try { return JSON.parse(storage.getItem(key) || "null") || {}; } catch (err) { return {}; }
  }

  /** Everything known about each person, gathered across the parts of a form. */
  function collectPeople(storage) {
    const people = new Map();
    PEOPLE.forEach(entry => {
      const saved = read(storage, entry.key);
      const person = people.get(personId(entry)) || { id: personId(entry), form: entry.form, label: entry.label, who: entry.who, details: {} };
      Object.entries(entry.map).forEach(([detail, fieldId]) => {
        if (!fieldId) return;
        if (detail === "unit") {
          const unit = ["apt", "ste", "flr"].find(name => saved[`${fieldId}${name}`] === true);
          if (unit) person.details.unit = unit;
        } else if (detail === "sexMale" || detail === "sexFemale") {
          if (saved[fieldId] === true) person.details.sex = detail;
        } else if (saved[fieldId] !== undefined && saved[fieldId] !== null && typeof saved[fieldId] !== "boolean" && String(saved[fieldId]).trim()) {
          person.details[detail] = String(saved[fieldId]).trim();
        }
      });
      people.set(person.id, person);
    });
    return Array.from(people.values()).filter(person => person.details.last || person.details.first);
  }

  function targetsFor(formId, pageName) {
    return PEOPLE.filter(entry => entry.form === formId && entry.page === pageName);
  }

  /** Which boxes on this page would be filled. Never includes a box with text. */
  function plan(target, person, doc) {
    const steps = [];
    Object.entries(target.map).forEach(([detail, fieldId]) => {
      if (!fieldId) return;
      if (detail === "unit") {
        const boxes = ["apt", "ste", "flr"].map(name => doc.getElementById(`${fieldId}${name}`));
        const box = person.details.unit && doc.getElementById(`${fieldId}${person.details.unit}`);
        if (box && !boxes.some(item => item && item.checked)) steps.push({ element: box, check: true });
      } else if (detail === "sexMale" || detail === "sexFemale") {
        const element = doc.getElementById(fieldId);
        const other = doc.getElementById(target.map[detail === "sexMale" ? "sexFemale" : "sexMale"]);
        if (element && person.details.sex === detail && !element.checked && !(other && other.checked)) steps.push({ element, check: true });
      } else {
        const element = doc.getElementById(fieldId);
        const value = person.details[detail];
        if (!element || !value || element.value.trim()) return;
        const digits = value.replace(/\D/g, "");
        const fitted = element.maxLength > 0 && value.length > element.maxLength ? digits : value;
        if (element.maxLength > 0 && fitted.length > element.maxLength) return;
        if (element.tagName === "SELECT" && !Array.from(element.options).some(option => option.value === fitted)) return;
        steps.push({ element, value: fitted });
      }
    });
    return steps;
  }

  function apply(steps) {
    steps.forEach(step => {
      if (step.check) step.element.checked = true;
      else step.element.value = step.value;
      step.element.classList.add("fv-reused");
      step.element.dispatchEvent(new Event("input", { bubbles: true }));
      step.element.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  const api = { PEOPLE, collectPeople, targetsFor, plan, apply, personId };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FillvisaReuse = api;
})(typeof window !== "undefined" ? window : globalThis);
