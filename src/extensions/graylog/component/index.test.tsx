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
  it('marks the stream id as required and explains the legacy requirement', () => {
    const textfield = screen.getByTestId('textField-Stream ID (required)');
    expect(textfield).toBeRequired();
    expect(textfield).toHaveAttribute('placeholder', 'Required for Graylog 4.x legacy alerts');
  });

  describe.each([
    ['URL', 'url', undefined],
    ['Stream ID (required)', 'streamId', undefined],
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
