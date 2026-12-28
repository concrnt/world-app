import type { Meta, StoryObj } from '@storybook/react-vite'
import { RefreshButton } from './RefreshButton'

const meta = {
    title: 'ui/RefreshButton',
    component: RefreshButton,
    parameters: {
        layout: 'centered'
    },
    tags: ['autodocs'],
    argTypes: {
        size: { control: 'number' },
        style: { control: 'object' }
    },
    args: {
        onRefresh: () => new Promise((resolve) => setTimeout(resolve, 1500)),
        size: 16,
        style: {}
    }
} satisfies Meta<typeof RefreshButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Instant: Story = {
    args: {
        onRefresh: () => Promise.resolve()
    }
}
