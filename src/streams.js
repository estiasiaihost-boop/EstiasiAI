// The four A/L streams and the three subjects each one studies. Subject names must match the `subject` of uploaded papers.
export const STREAMS = {
  Bio: ['Biology', 'Physics', 'Chemistry'],
  Maths: ['Combined Maths', 'Physics', 'Chemistry'],
  Technology: ['SFT', 'ET', 'ICT'],
  Commerce: ['Accounting', 'Business Studies', 'Economics'], // to be confirmed by the owner
};
export const streamNames = () => Object.keys(STREAMS);
