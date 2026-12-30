const MOST_STARTS = 3;
const PORTS_NOT_BOUND = /^Timed out after \d+ms while waiting for container ports to be bound to the host$/;

export const startContainer = async <Started>(
  name: string,
  start: () => Promise<Started>,
  print: (line: string) => void = console.warn,
): Promise<Started> => {
  for (let starts = 1; ; starts += 1) {
    try {
      return await start();
    } catch (error) {
      if (starts === MOST_STARTS || !(error instanceof Error && PORTS_NOT_BOUND.test(error.message))) throw error;
      print(`${name}: ${error.message}. Making start ${starts + 1} of ${MOST_STARTS}.`);
    }
  }
};
