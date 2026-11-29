import React from 'react';
import TextField from '../../../mainview/components/fields/TextField';

export const Graylog = ({ observable, index, updateFieldWithValue, translate }: any) => (
  <>
    <TextField
      label={translate('URL')}
      variant="standard"
      placeholder={translate('HTTPS required for remote endpoints')}
      value={observable.url}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => updateFieldWithValue('url', index, event.target.value)}
    />
    <TextField
      label={translate('Stream ID')}
      variant="standard"
      placeholder={translate('Optional for monitoring; required for detailed diagnostics')}
      value={observable.streamId}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
        updateFieldWithValue('streamId', index, event.target.value)
      }
    />
    <TextField
      label={translate('Username')}
      variant="standard"
      value={observable.username}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
        updateFieldWithValue('username', index, event.target.value)
      }
    />
    <TextField
      label={translate('Password')}
      variant="standard"
      type="password"
      value={observable.password}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
        updateFieldWithValue('password', index, event.target.value)
      }
    />
  </>
);
