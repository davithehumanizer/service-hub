interface User {
  id: number;
  name: string;
  email: string;
  profile: Profile;
  role?: { name: string };
}

interface Profile {
  firstName: string;
  lastName: string;
  phone: string;
  address: string;
  city: string;
  country: string;
  createdAt: Date;
  onboardingCompleted: boolean;
  /** Of the e-mails sent to the account. */
  language?: string | null;
}

export type { User, Profile };
