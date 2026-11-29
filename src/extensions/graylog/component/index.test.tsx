/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Graylog } from '.';
import { faker } from '@faker-js/faker';
import { expect, describe, it, vi, beforeEach } from 'vitest';

vi.mock('../../../mainview/components/fields/TextField', () => ({
  __esModule: true,
  default: ({ isRequired, ...props }: any) => (
    <input data-testid={`textField-${props.label}`} required={isRequired} {...props} />
  ),
}));

describe('Graylog Monitor', () => {
  const expectedObservable = {
    apiKey: faker.lorem.word(),
  };
  const expectedIndex = faker.number.int();
  const updateFieldMock = vi.fn();
  const translateMock = (val: string): string => val;
  beforeEach(() => {
    updateFieldMock.mockClear();
    render(
      <Graylog
        observable={expectedObservable}
        index={expectedIndex}
        updateFieldWithValue={updateFieldMock}
        translate={translateMock}
      />
    );
  });
  it('explains that the stream id is optional for monitoring and required for diagnostics', () => {
    const textfield = screen.getByTestId('textField-Stream ID');
    expect(textfield).not.toBeRequired();
    expect(textfield).toHaveAttribute('placeholder', 'Optional for monitoring; required for detailed diagnostics');
    expect(screen.getByTestId('textField-URL')).toHaveAttribute('placeholder', 'HTTPS required for remote endpoints');
  });

  describe.each([
    ['URL', 'url', undefined],
    ['Stream ID', 'streamId', undefined],
    ['Username', 'username', undefined],
    ['Password', 'password', 'password'],
  ])('%s', (label: string, value: string, type: string) => {
    it('should have correct textfield attributes', () => {
      const textfield = screen.getByTestId(`textField-${label}`);
      expect(textfield).toHaveAttribute('label', label);
      expect(textfield).toHaveAttribute('variant', 'standard');
      if (type) expect(textfield).toHaveAttribute('type', type);
      expect(textfield).toHaveAttribute('value', (expectedObservable as any)[value]);
    });

    it('should call update field on change event', () => {
      const expectedValue = faker.lorem.word();
      const textfield = screen.getByTestId(`textField-${label}`);
      fireEvent.change(textfield, { target: { value: expectedValue } });
      expect(updateFieldMock).toBeCalledWith(value, expectedIndex, expectedValue);
    });
  });
});
